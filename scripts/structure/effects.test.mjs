import assert from "node:assert/strict";
import { test } from "vitest";
import { checkEffects } from "./effects.mjs";

const kinds = (source, allow = { "src/a.tsx": "理由" }, file = "src/a.tsx") =>
  checkEffects(new Map([[file, source], ["allow.json", typeof allow === "string" ? allow : JSON.stringify(allow, null, 1)]]), { effects: { files: ["src/**"], notTests: ["**/*.test.tsx"], allowFile: "allow.json" } }).map((v) => v.key.replace(/^effect:/, ""));
const R = 'import { useEffect } from "react";\n';
const body = (code) => `${R}export function A({ a }) {\n  ${code}\n}`;

test("一覧にない・もう使っていない・理由が空・順が違うを見つけ、テストのファイルは見ない", () => {
  const ok = body("useEffect(() => { document.title = a; });");
  assert.deepEqual(kinds(ok), []);
  assert.deepEqual(kinds(ok, {}), ["src/a.tsx:new"]);
  assert.deepEqual(kinds(ok, { "src/a.tsx": " " }), ["src/a.tsx:reason"]);
  assert.deepEqual(kinds("export {};"), ["src/a.tsx:stale"]);
  assert.deepEqual(kinds(ok, { "src/b.tsx": "x", "src/a.tsx": "y" }), ["src/b.tsx:stale", "src/a.tsx:order"]);
  assert.deepEqual(kinds(ok, {}, "src/a.test.tsx"), []);
  assert.deepEqual(kinds(ok, '{\n  "src/a.tsx": "x",\n  "src/a.tsx": "y"\n}'), ["src/a.tsx:twice"]);
});
test("検査が追えない取り込み方を止め、型だけの取り込みは通す", () => {
  const hidden = (s) => kinds(s, {}).filter((k) => k.includes("hidden")).length;
  for (const s of ['import React from "react"; React.useEffect(f);', 'import * as R from "react"; R.useEffect(f);', 'import { useEffect as fx } from "react"; fx(f);', 'export { useEffect } from "react";', 'export * from "react";', 'const { useEffect } = require("react");', 'const { useEffect } = await import("react");', 'import { default as R } from "react"; R.useEffect(f);', 'import { useEffect } from "react"; export { useEffect };', 'import { useEffect } from "react"; const fx = useEffect;', 'import { useEffect } from "react"; use({ useEffect });'])
    assert.equal(hidden(s), 1, s);
  assert.equal(hidden('import type * as R from "react"; type F = typeof R.useEffect;'), 0);
  assert.equal(hidden('import { useEffect } from "./own";'), 0);
  assert.equal(hidden('import { useEffect } from "react"; const h = { useEffect: use }; h.useEffect(); interface A { useEffect?: () => void }'), 0);
});
