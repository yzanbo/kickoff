import assert from "node:assert/strict";
import { test } from "vitest";
import { checkEffects } from "./effects.mjs";

const kinds = (source, allow = { "src/a.tsx": "理由" }, file = "src/a.tsx") =>
  checkEffects(new Map([[file, source], ["allow.json", typeof allow === "string" ? allow : JSON.stringify(allow, null, 1)]]), { effects: { files: ["src/**"], notTests: ["**/*.test.tsx"], allowFile: "allow.json" } }).map((v) => v.key.replace(/^effect:/, ""));
const R = 'import { useEffect, useRef, useState } from "react";\n';
const body = (code, before = "") => `${R}export function A({ onDone, target }) {\n  const [a, setA] = useState(0);\n  const n = useRef(0);\n  const el = useRef(null);\n${before}  ${code}\n}`;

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
test("state・親への知らせ・ref への書き込みだけの effect を見つける（手元の関数の先・何もしない片付けも）", () => {
  const inside = (code, before) => kinds(body(code, before)).length;
  assert.equal(inside("useEffect(() => setA(1), [a]);"), 1);
  assert.equal(inside("useEffect(() => { n.current = a; });"), 1);
  assert.equal(inside("useEffect(() => { if (a) onDone(a); }, [a]);"), 1);
  assert.equal(inside("useEffect(() => { reset(); }, [a]);", "  const reset = () => setA(0);\n"), 1);
  assert.equal(inside("useEffect(() => { setA(1); return () => {}; }, [a]);"), 1);
  assert.equal(inside("useEffect(() => setA(1), [a]);", "  // 残す: 渡された先で保存する\n  // 2 行目\n"), 0);
  assert.equal(inside("useEffect(() => setA(1), [a]);", "  // 残す：理由\n"), 0);
  for (const c of ["// 残す:", "// 前の値を残す: 理由"]) assert.equal(inside("useEffect(() => setA(1), [a]);", `  ${c}\n`), 1);
  assert.deepEqual(kinds(body("useEffect(() => el.current.focus());", "  // 残す: もう要らない\n")), ["src/a.tsx:7:keep"]);
});
test("すり抜けやすい書き方も見つける（親の setX・set で始まらない state・startTransition・forEach・console・async・片付けの中だけ）", () => {
  const A = (code, before = "") => `import { startTransition, useEffect, useState } from "react";\nexport function A({ setValue, items, props }) {\n  const [a, setA] = useState(0);\n  const [b, updateB] = useState(0);\n${before}  ${code}\n}`;
  const found = (code, before) => kinds(A(code, before)).map((k) => k.split(":").at(-1));
  for (const c of ["setValue(a)", "props.setValue(a)", "updateB(a)", "startTransition(() => setA(1))", "items.forEach((x) => setA(x))", "items.forEach(setA)", "console.log(a); setA(1)", "(async () => setA(1))()", "return () => setA(0)", "return stop"]) assert.deepEqual(found(`useEffect(() => { ${c}; }, [a]);`, "  const stop = () => setA(0);\n"), ["inside"], c);
  assert.deepEqual(found("useEffect(() => () => setA(0), [a]);"), ["inside"]);
  // 同じ名前の関数がほかの部品にあっても、その部品の中のものを読む
  const other = "\nfunction B() { const go = () => document.title; return go; }";
  assert.equal(kinds(A("useEffect(() => { go(); }, [a]);", "  const go = () => setA(1);\n") + other).length, 1);
  assert.equal(kinds(A("useEffect(() => { setA(1); go(); }, [a]);") + "\nfunction B() { const [c, setC] = useState(0); const go = () => setC(1); return go; }").length, 0);
  // 呼んだ関数の中・その場で呼ぶ関数の中に書いた関数も読む
  assert.deepEqual(found("useEffect(() => { go(); }, [a]);", "  const go = () => { const inner = () => setA(1); inner(); };\n"), ["inside"]);
  assert.deepEqual(found("useEffect(() => { (() => { const inner = () => setA(1); inner(); })(); }, [a]);"), ["inside"]);
  // 引数が同じ名前を隠していれば、渡された物を呼んでいる。返す値を使わずに呼んだ関数の中の return f() も、f を呼んだのと同じ
  const nested = "  const cb = () => setA(1);\n  const each = (cb) => { cb(); };\n  const send = () => { return items.save(a); };\n  const calc = () => { return items.pick(a); };\n";
  assert.deepEqual(found("useEffect(() => { each(() => items.stop()); }, [a]);", nested), []);
  assert.deepEqual(found("useEffect(() => { send(); setA(1); }, [a]);", nested), []);
  assert.deepEqual(found("useEffect(() => { setA(calc()); }, [a]);", nested), ["inside"]);
  assert.deepEqual(found("useEffect(() => { cb(); }, [a]);", nested), ["inside"]);
  // 中の関数が、外の関数と同じ名前でも読む
  assert.deepEqual(found("useEffect(() => { go(); }, [a]);", "  const go = () => { const go = () => setA(1); go(); };\n"), ["inside"]);
});
test("許可の一覧が JSON として読めなければ、ファイルの名前を添えて知らせる", () => {
  assert.deepEqual(kinds(body("useEffect(() => { document.title = a; });"), "{\n<<<<<<< HEAD\n}"), ["json"]);
});
test("外の物に触るものは通す（要素・大きさ・タイマー・片付け・知らない関数）", () => {
  for (const c of ["el.current.focus()", "setA(target.scrollHeight)", "setTimeout(() => setA(1), 5)", "save(a)", "void load().then(setA)", "target.title = a; setA(1)", "return target.onEvent(setA)", "target.setValue(a)", "a.forEach((x) => x.focus())", "(async () => { await save(a); setA(1); })()", "return () => { n.current = 0; }", "return () => target.stop()", "const go = () => { const h = () => el.current.offsetHeight; setA(h()); }; go()"]) assert.deepEqual(kinds(body(`useEffect(() => { ${c}; });`)), [], c);
  assert.deepEqual(kinds(body("useEffect(() => store.subscribe(setA), []);")), []);
});
