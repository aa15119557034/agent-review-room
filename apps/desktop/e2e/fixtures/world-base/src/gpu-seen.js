// 大块东西看不看得见，直接问显卡（occlude.js 用，`?ask=off` 关掉）。
// 包围盒的办法对草地、樱花冠、远处整片树不灵：盒子太大，总有一角露在外面。
// 这里在真正画它的那一次绘制外面套一个「有没有像素通过深度测试」的查询，几帧后取结果，不等显卡：
//   - 连着两次一个像素都没有，就不画了；
//   - 离镜头 25 米内的一律照画：走半步就可能从窗框、门缝后面露出来，等不到问完；
//   - 隔一阵、走开半米、或者转头带进了当时画面外的部分，就再画一次问一次，看得见就马上放回来。
// 不引用 three，检查脚本可以直接跑。

const REST = 20, AGAIN = 24, LIGHT = 2.5, STEP = 0.5, TURN = Math.cos(0.03), BATCH = 14, FREE = 40; // frames, frames, how much less often small things are asked about, metres, camera turn, questions a frame about hidden and about drawn meshes

/** What to do with one heavy mesh this frame. `c` holds what the last answer was based on. Returns 'draw' | 'ask' | 'skip'. */
export function plan(c, { frame, moved, facing, room, near = false, slow = 1 }) {
  if (near) { c.hidden = false; c.empty = 0; return 'draw'; }
  if (c.waiting) return c.hidden ? 'skip' : 'draw';
  if (!c.hidden) return room && (c.empty > 0 || frame - c.asked >= AGAIN * slow) ? 'ask' : 'draw';
  const turned = !c.whole && facing < TURN;
  if (turned || moved > STEP * 2) return 'ask'; // too long ago or partly unknown: never leave it out unasked
  if (moved > STEP || frame - c.asked >= REST * slow) return room ? 'ask' : 'skip';
  return 'skip';
}

/** The answer has come back. */
export function answer(c, seen) {
  c.waiting = false;
  if (seen) { c.hidden = false; c.empty = 0; } else if (c.hidden || ++c.empty >= 2) { c.hidden = true; c.empty = 0; }
}

export function createSeen({ gl, camera, whole, near }) {
  const KIND = gl.ANY_SAMPLES_PASSED;
  const list = [];
  let frame = 0, live = false, open = null;
  function wrap(c) {
    const { mesh } = c, before = mesh.onBeforeRender, after = mesh.onAfterRender;
    mesh.onBeforeRender = function (renderer, scene, cam, ...rest) {
      before.call(this, renderer, scene, cam, ...rest);
      if (!live || cam !== camera || !c.ask || open) return;
      c.ask = false;
      open = c;
      c.query ??= gl.createQuery();
      gl.beginQuery(KIND, c.query);
    };
    mesh.onAfterRender = function (...rest) {
      if (open === c) {
        gl.endQuery(KIND);
        open = null; c.waiting = true; c.asked = frame;
        c.eye = c.nextEye; c.way = c.nextWay; c.whole = c.nextWhole;
      }
      after.apply(this, rest);
    };
  }
  return {
    list,
    add(item, light = false) {
      const c = { item, mesh: item.mesh, slow: light ? LIGHT : 1, hidden: false, empty: 0, asked: -((list.length * 7) % (AGAIN * (light ? LIGHT : 1))), waiting: false, ask: false, whole: false, eye: null, way: null, query: null };
      list.push(c); wrap(c);
      return c;
    },
    /** Before the main picture. Calls show(item, wanted) for every mesh it knows. */
    begin(eye, way, show) {
      frame++; live = true;
      let left = BATCH, free = FREE;
      const here = [eye.x, eye.y, eye.z], look = [way.x, way.y, way.z];
      for (const c of list) {
        if (c.waiting && frame - c.asked > 1 && gl.getQueryParameter(c.query, gl.QUERY_RESULT_AVAILABLE)) answer(c, !!gl.getQueryParameter(c.query, gl.QUERY_RESULT));
        const moved = c.eye ? Math.hypot(here[0] - c.eye[0], here[1] - c.eye[1], here[2] - c.eye[2]) : 0;
        const facing = c.way ? look[0] * c.way[0] + look[1] * c.way[1] + look[2] * c.way[2] : 1;
        if (c.item.covered) { c.ask = false; continue; } // already known to be behind something
        // Asking about something that is drawn anyway costs nothing; asking about a hidden one means drawing it.
        const what = plan(c, { frame, moved, facing, near: near(c.item), slow: c.slow, room: (c.hidden ? left : free) > 0 });
        c.ask = what === 'ask';
        if (c.ask) { c.hidden ? left-- : free--; c.nextEye = here; c.nextWay = look; c.nextWhole = whole(c.item); }
        show(c.item, what !== 'skip');
      }
    },
    end() {
      live = false;
      // Still unasked: it lies outside the picture and was not drawn. What was known about it is out of date.
      for (const c of list) if (c.ask) { c.ask = c.hidden = false; c.empty = 0; c.asked = frame; }
    },
    reset() { for (const c of list) { c.hidden = false; c.empty = 0; if (c.waiting) { gl.deleteQuery(c.query); c.query = null; c.waiting = false; } } },
    get hidden() { return list.reduce((n, c) => n + (c.hidden ? 1 : 0), 0); },
  };
}
