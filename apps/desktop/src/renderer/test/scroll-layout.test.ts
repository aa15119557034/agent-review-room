import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * C-71：内容超出面板、滚轮又滚不动。后面的样式表用 `overflow: hidden` 简写盖掉了前面的 `overflow-y: auto`，
 * 单看任何一个文件都看不出来，所以这里按加载顺序把同一个选择器的声明叠起来看最后生效的值。
 * 只认选择器完全相同的规则（同等优先级、后面的赢），@media 里的规则也按出现顺序算进去。
 */

const here = dirname(fileURLToPath(import.meta.url));
// 打包后的先后：组件里 import 的 css 在前（main.tsx 先 import App），然后是 main.tsx 里这四个
const FILES = ["ui/settings.css", "ui/workspace.css", "ui/world/world.css", "styles.css", "theme-apple.css", "polish.css", "sources.css"];
const css = FILES.map((f) => readFileSync(join(here, "..", f), "utf8")).join("\n").replace(/\/\*[\s\S]*?\*\//g, "");

function declared(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, head, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!head!.split(",").some((s) => s.trim() === selector)) continue;
    for (const decl of body!.split(";")) {
      const at = decl.indexOf(":");
      if (at < 0) continue;
      const prop = decl.slice(0, at).trim();
      const value = decl.slice(at + 1).trim();
      if (prop === "overflow") {
        const [x, y] = value.split(/\s+/);
        out.set("overflow-y", y ?? x!);
      } else if (prop === "flex") {
        out.set("flex-shrink", value.split(/\s+/)[1] ?? (value === "none" ? "0" : "1"));
      } else out.set(prop, value);
    }
  }
  return out;
}

describe("超出面板的内容要能滚到（C-71）", () => {
  it("设置页和「秘书」页右边一栏能上下滚", () => {
    assert.equal(declared(".console-page").get("overflow-y"), "auto");
  });

  it("讨论室右栏的卡片不被压扁，由整栏来滚", () => {
    assert.equal(declared(".disc-side").get("overflow-y"), "auto");
    assert.equal(declared(".side-card").get("flex-shrink"), "0");
  });

  it("讨论室里展开的检索资料会自己缩、自己滚，不把输入区挤出面板", () => {
    const research = declared(".disc-main > .project-research");
    assert.equal(research.get("flex-shrink"), "1");
    assert.equal(research.get("overflow-y"), "auto");
  });
});
