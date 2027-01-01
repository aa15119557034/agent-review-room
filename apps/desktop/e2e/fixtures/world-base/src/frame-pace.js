// 帧率稳定器（只在 ?lab=1 时安装，`?pace=off` 关掉）。
// 目标（江浩 2026-12-29）：平均 55～60 帧，最低 45～50 帧，波动要小，掉帧时要平滑。
//   1. 量显卡每帧用时，快要超出时降内部分辨率，宽裕时再升回来；画面历史在屏幕分辨率上，换档看不出跳变（upscale.js）；
//   2. 升档后很快又撑不住，就在一段时间里不再试那一档，避免来回跳；
//   3. 动画的时间步长做平滑，偶尔一帧慢了，人和镜头不会猛跳一下。
// 不引用 three，检查脚本 scripts/check-frame-pace.cjs 可以直接跑。

export const BUDGET = Object.freeze({ over: 14, far: 17.5, room: 12 }); // GPU ms; a 65 Hz screen leaves 15.4 for everything

/** Decides which level (0 = sharpest) to draw at from the measured GPU times. */
export function createLevelControl({ levels, start, budget = BUDGET }) {
  let level = start, quick = 0, slow = 0, hot = 0, since = 0, cameUp = false, best = 0, fixed = false;
  const barred = new Map(); // level → frames left
  // Measured on a 3060 (18.4 / 14.9 / 14.3 ms at 1 / 0.77 / 0.59): about a third of a frame follows the number of pixels, the rest is geometry.
  const expect = (ms, from, to) => ms * (0.65 + 0.35 * (levels[to] / levels[from]) ** 2);
  function move(to) {
    const ratio = expect(1, level, to);
    cameUp = to < level;
    level = to; quick *= ratio; slow *= ratio; hot = 0; since = 0;
  }
  return {
    get level() { return level; },
    get average() { return slow; },
    /** The sharpest level it may use; `auto` off keeps to that one. Returns true when the level changed. */
    limit(top, auto) {
      best = top; fixed = !auto; barred.clear();
      const to = fixed ? best : Math.max(level, best);
      if (to === level) return false;
      move(to); cameUp = false;
      return true;
    },
    /** One finished GPU frame. Returns true when the level changed. */
    add(ms) {
      since++;
      for (const [k, left] of barred) left > 1 ? barred.set(k, left - 1) : barred.delete(k);
      if (!slow) quick = slow = ms;
      quick += (Math.min(ms, 40) - quick) * 0.2;
      slow += (Math.min(ms, 40) - slow) * 0.03;
      if (fixed || since < 6) return false; // times measured before the change are still arriving
      hot = quick > budget.over ? hot + 1 : 0;
      if (level < levels.length - 1 && (hot >= 8 || (quick > budget.far && hot >= 3))) {
        if (cameUp && since < 600) barred.set(level, 1800);
        let to = level + 1;
        while (to < levels.length - 1 && expect(quick, level, to) > budget.over) to++;
        move(to);
        return true;
      }
      if (level > best && since > 150 && !barred.has(level - 1) && Math.max(quick, expect(slow, level, level - 1)) < budget.over && expect(slow, level, level - 1) < budget.room) {
        move(level - 1);
        return true;
      }
      return false;
    },
  };
}

/** Evens out the time step. The steps still add up to the real time. */
export function createSmoothStep(limit = 0.05) {
  let step = 1 / 60, owed = 0;
  return (dt) => {
    if (dt > 0.25) { owed = 0; return Math.min(dt, limit); } // the page was asleep
    step += (Math.min(dt, limit) - step) * 0.15;
    owed += dt;
    const pay = Math.min(limit, Math.max(step * 0.6, Math.min(step * 1.35, step + (owed - step) * 0.25)));
    const paid = Math.max(0, Math.min(pay, owed));
    owed = Math.min(owed - paid, 0.1);
    return paid;
  };
}

/** GPU time of whole frames. Reads never wait for the card. */
export function createGpuClock(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const free = [], waiting = [];
  let open = null;
  return {
    begin() {
      // Only one timer can run at a time: leave it to a measuring script that started one.
      if (open || waiting.length > 6 || gl.getQuery(ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) return;
      open = free.pop() ?? gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, open);
    },
    end() {
      if (!open) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      waiting.push(open); open = null;
    },
    read(take) {
      const lost = gl.getParameter(ext.GPU_DISJOINT_EXT);
      while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
        const query = waiting.shift();
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        free.push(query);
        if (!lost && ms > 0) take(ms);
      }
    },
  };
}

export function installPace({ gl, upscale, levels }) {
  const query = new URLSearchParams(location.search);
  if (query.get('pace') === 'off') return null;
  const clock = createGpuClock(gl), smooth = createSmoothStep();
  const control = clock && upscale && !upscale.fixed ? createLevelControl({ levels, start: levels.indexOf(upscale.scale) }) : null;
  const history = new Float32Array(1200), cpu = new Float32Array(1200), draw = new Float32Array(1200);
  const usual = levels.indexOf(upscale?.scale);
  let n = 0, frames = 0, began = 0, drawn = 0;
  return {
    smooth, history,
    /** Milliseconds of script per frame, newest at frames - 1 (rings of 1200): cpu = the whole frame, draw = the picture alone. */
    cpu, draw, get frames() { return frames; },
    drawing() { drawn = performance.now(); },
    get gpu() { return control?.average ?? history[(n + history.length - 1) % history.length]; },
    get scale() { return upscale?.scale ?? 1; },
    /** The sharpest level allowed; auto off keeps to it. A card that cannot be timed starts no sharper than the usual level. */
    limit(top, auto) {
      if (!upscale || upscale.fixed) return;
      if (!control) upscale.setScale(levels[auto ? Math.max(top, usual) : top]);
      else if (control.limit(top, auto)) upscale.setScale(levels[control.level]);
    },
    /** The last frame left room for work that can wait. */
    get calm() { return !n || history[(n - 1) % history.length] < 17; },
    begin() { began = performance.now(); clock?.begin(); },
    end() {
      const done = performance.now(), at = frames++ % cpu.length;
      cpu[at] = done - began; draw[at] = drawn ? done - drawn : 0;
      clock?.end();
      clock?.read((ms) => {
        history[n++ % history.length] = ms;
        if (control?.add(ms)) upscale.setScale(levels[control.level]);
      });
    },
  };
}
