import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";

// 地の色の決まり（tokens.css の頭のコメント）: 面は --bg-sunken・--bg・--bg-elev・--bg-strong、重ねは --fill-*。
// 決まった色の「乗せたとき」を足したり、文字の色を割合の数字で直に混ぜたりすると、場所ごとにグレーがまたばらつく

const root = path.join(process.cwd(), "src");
const tokensFile = path.join(root, "foundation/ui/styles/tokens.css");
const cssFiles = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".css"))
  .map((f) => path.join(root, f));
/** コメントを除いた CSS（説明の文の中の名前を数えない） */
const read = (file: string) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = read(tokensFile);
/** 地ではない所（スクロールバーのつまみは、線と同じく文字の色から作る前景の印） */
const notSurfaces = new Set([tokensFile, path.join(root, "foundation/ui/styles/scrollbar.css")]);

test("地の変数（--bg-*・--fill-*）は tokens.css で定義したものだけを使う", () => {
  const defined = new Set([...tokens.matchAll(/(--(?:bg|fill)(?:-[a-z]+)*)\s*:/g)].map((m) => m[1]));
  const unknown: string[] = [];
  for (const file of cssFiles) {
    for (const m of read(file).matchAll(/var\((--(?:bg|fill)(?:-[a-z]+)*)[,)]/g)) {
      if (!defined.has(m[1])) unknown.push(`${path.relative(root, file)}: ${m[1]}`);
    }
  }
  assert.deepEqual(unknown, []);
});

test("地に文字の色を割合の数字で直に混ぜない（重ねの --fill-* か、割合の --fill-*-amount を使う）", () => {
  const raw: string[] = [];
  for (const file of cssFiles) {
    if (notSurfaces.has(file)) continue;
    for (const m of read(file).matchAll(/(background(?:-color)?|--[a-z-]*bg)\s*:[^;]*color-mix\(in srgb, var\(--text\) [\d.]+%/g)) {
      raw.push(`${path.relative(root, file)}: ${m[0]}`);
    }
  }
  assert.deepEqual(raw, []);
});
