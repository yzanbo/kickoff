import assert from "node:assert/strict";
import { test } from "vitest";
import { dropHandling, overHandling, resolveDrop, type DropDecision, type DropTargetRef, type KindsOf, type TargetRules, type TargetVerdict } from "./dropTargetModel";
import { dropFixture } from "./testing";

// 決め方だけを見る表（落とし先の値 context をそのまま判断にする）
type Types = { fixed: { context: TargetVerdict; plan: unknown }; local: { context: TargetVerdict; plan: unknown } };
const RULES = {
  fixed: { plan: ({ context }) => context, otherWindow: true },
  local: { plan: ({ context }) => context, otherWindow: false },
} satisfies TargetRules<Types>;
const { lookup, variants } = dropFixture;
const at = (id: string, context: TargetVerdict, kind: keyof Types = "fixed"): DropTargetRef => ({ id, kind, context, half: "after" });
const ok = (passOn: boolean, note: string | null = null): TargetVerdict => ({ kind: "ok", plan: null, note, passOn });
const blocked = (reason: string | null): TargetVerdict => ({ kind: "blocked", reason });
const PASS: TargetVerdict = { kind: "pass" };

test("resolveDrop: 内側から聞き、pass でない最初の落とし先が受ける。外へ渡さない判断で止まり、印は ok と blocked だけ", () => {
  const d = resolveDrop([at("a", PASS), at("b", { kind: "ignore" }), at("c", ok(false))], variants.same, RULES, lookup);
  assert.deepEqual(d, { kind: "taken", target: at("b", { kind: "ignore" }), verdict: { kind: "ignore" }, marks: [], hint: null, keeps: true });
  assert.deepEqual(resolveDrop([at("a", PASS), at("b", PASS)], variants.same, RULES, lookup), { kind: "none" });
  assert.deepEqual(resolveDrop([], variants.same, RULES, lookup), { kind: "none" });
});

test("resolveDrop: 外へも渡す ok は外側にも聞き、受けた落とし先にも印を付ける（文は外側のものを後に出す。外側で止まれば外へ渡さない）", () => {
  const d = resolveDrop([at("column", ok(true, "子チャットの 1 件は移しません")), at("lane", blocked("つなげません")), at("page", ok(false))], variants.same, RULES, lookup);
  assert.deepEqual(d.kind === "taken" && [d.target.id, d.marks, d.hint, d.keeps], [
    "column",
    [{ id: "column", mark: "ok" }, { id: "lane", mark: "blocked" }],
    { text: "つなげません", tone: "error" },
    true,
  ]);
  // 外側が知らせを出さなければ、内側の知らせのまま。どれも止めなければ外へ渡す
  const open = resolveDrop([at("column", ok(true, "知らせ")), at("lane", PASS)], variants.same, RULES, lookup);
  assert.deepEqual(open.kind === "taken" && [open.marks, open.hint, open.keeps], [[{ id: "column", mark: "ok" }], { text: "知らせ", tone: "note" }, false]);
});

test("resolveDrop: 位置のある ok はその位置を印にし、理由のない blocked は文を出さない。ほかのウィンドウからは otherWindow の落とし先だけに聞く", () => {
  const line = resolveDrop([at("row", { kind: "ok", plan: null, note: null, passOn: false, at: "before" })], variants.same, RULES, lookup);
  assert.deepEqual(line.kind === "taken" && line.marks, [{ id: "row", mark: "before" }]);
  const quiet = resolveDrop([at("row", blocked(null))], variants.same, RULES, lookup);
  assert.deepEqual(quiet.kind === "taken" && [quiet.marks, quiet.hint], [[{ id: "row", mark: "blocked" }], null]);
  const foreign = resolveDrop([at("inner", ok(false), "local"), at("outer", ok(false))], variants.otherWindowOver, RULES, lookup);
  assert.equal(foreign.kind === "taken" && foreign.target.id, "outer");
});

test("overHandling・dropHandling: 判断ごとのイベントの扱い（受ける・外へ渡さない・落としたら動く）", () => {
  const decide = (verdict: TargetVerdict, keeps: boolean): DropDecision => ({ kind: "taken", target: at("t", verdict), verdict: verdict as Exclude<TargetVerdict, { kind: "pass" }>, marks: [], hint: null, keeps });
  const rows: [string, DropDecision, ReturnType<typeof overHandling>, ReturnType<typeof dropHandling>][] = [
    ["none", { kind: "none" }, { accept: false, stop: false }, { prevent: false, stop: false, run: false }],
    ["ok", decide(ok(false), true), { accept: true, stop: true }, { prevent: true, stop: true, run: true }],
    ["ok（外へも渡す）", decide(ok(true), false), { accept: true, stop: false }, { prevent: true, stop: false, run: true }],
    ["unchanged", decide({ kind: "unchanged" }, true), { accept: true, stop: true }, { prevent: true, stop: true, run: false }],
    ["ignore", decide({ kind: "ignore" }, true), { accept: false, stop: true }, { prevent: true, stop: true, run: false }],
    ["blocked", decide(blocked("x"), true), { accept: false, stop: true }, { prevent: true, stop: true, run: false }],
  ];
  for (const [name, d, over, drop] of rows) {
    assert.deepEqual(overHandling(d), over, name);
    assert.deepEqual(dropHandling(d), drop, name);
  }
});

test("KindsOf: 画面の種類の表のうち、判断に要る値と計画が同じ形の種類の名前だけを受ける（違う形・表にない名前は型の検査で落ちる）", () => {
  type Screen = { a: { context: number; plan: string }; b: { context: number; plan: string }; c: { context: string; plan: string } };
  const same: KindsOf<Screen, { context: number; plan: string }>[] = ["a", "b"];
  // @ts-expect-error 形の違う種類は受けない
  const other: KindsOf<Screen, { context: number; plan: string }> = "c";
  // @ts-expect-error 表にない名前は受けない
  const missing: KindsOf<Screen, { context: number; plan: string }> = "d";
  assert.deepEqual([...same, other, missing], ["a", "b", "c", "d"]);
});
