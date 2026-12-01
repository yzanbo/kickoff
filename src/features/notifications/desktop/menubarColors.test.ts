import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { MENUBAR_STATE_COLORS, type Rgb } from "./menubarColors";

const hex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** tokens.css の :root（ダーク）と :root[data-theme="light"] の塊から、--dot-<名前> の値を読む */
function cssDots(): Record<"dark" | "light", Record<string, string>> {
  const css = readFileSync(path.join(process.cwd(), "src/foundation/ui/styles/tokens.css"), "utf8");
  const block = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    return css.slice(start, css.indexOf("}", start));
  };
  const dots = (text: string) => Object.fromEntries([...text.matchAll(/--dot-([a-z-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  return { dark: dots(block(":root")), light: dots(block(':root[data-theme="light"]')) };
}

test("メニューバーの状態の色は、画面の状態の点（tokens.css の --dot-*）と同じ値", () => {
  const css = cssDots();
  for (const theme of ["dark", "light"] as const) {
    const colors = MENUBAR_STATE_COLORS[theme];
    assert.deepEqual(
      { needs_input: hex(colors.needs_input), running: hex(colors.running), unread: hex(colors.unread) },
      { needs_input: css[theme]["needs-input"], running: css[theme].running, unread: css[theme].unread },
    );
  }
});
