import assert from "node:assert/strict";
import { test } from "vitest";
import { dropHandling, dropOutcome, overHandling, resolveDrop, type Dragged, type DropDecision, type DropTargetRef, type KindsOf, type TargetRules, type TargetVerdict } from "./dropTargetModel";
import { dropFixture } from "./testing";

// 決め方だけを見る表（落とし先の値 context をそのまま判断にする）
type Types = { fixed: { context: TargetVerdict; plan: unknown }; local: { context: TargetVerdict; plan: unknown } };
const RULES = {
  fixed: { plan: ({ context }) => context, otherWindow: { refused: "移せません" } },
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

test("overHandling・dropHandling: 判断ごとのイベントの扱い（受ける・外へ渡さない）", () => {
  const decide = (verdict: TargetVerdict, keeps: boolean): DropDecision => ({ kind: "taken", target: at("t", verdict), verdict: verdict as Exclude<TargetVerdict, { kind: "pass" }>, marks: [], hint: null, keeps });
  const rows: [string, DropDecision, ReturnType<typeof overHandling>, ReturnType<typeof dropHandling>][] = [
    ["none", { kind: "none" }, { accept: false, stop: false }, { prevent: false, stop: false }],
    ["ok", decide(ok(false), true), { accept: true, stop: true }, { prevent: true, stop: true }],
    ["ok（外へも渡す）", decide(ok(true), false), { accept: true, stop: false }, { prevent: true, stop: false }],
    ["unchanged", decide({ kind: "unchanged" }, true), { accept: true, stop: true }, { prevent: true, stop: true }],
    ["ignore", decide({ kind: "ignore" }, true), { accept: false, stop: true }, { prevent: true, stop: true }],
    ["blocked", decide(blocked("x"), true), { accept: false, stop: true }, { prevent: true, stop: true }],
  ];
  for (const [name, d, over, drop] of rows) {
    assert.deepEqual(overHandling(d), over, name);
    assert.deepEqual(dropHandling(d), drop, name);
  }
});

/** 道筋 path へ dragged を落としたときにすること（run は target の ID と、動きに渡す知らせだけにする） */
const outcome = (dragged: Dragged, ...path: DropTargetRef[]) => {
  const next = dropOutcome(path, resolveDrop(path, dragged, RULES, lookup), dragged, RULES, lookup);
  return next.kind === "run" ? [next.target.id, next.note, next.unseen] : next;
};
const NOTHING = { kind: "none" };

test("dropOutcome: 動くのは決めた落とし先の ok だけ。このウィンドウで運んだものは、理由も知らせも運んでいる間に出ているので、落としたときには出さない", () => {
  assert.deepEqual(outcome(variants.same, at("a", PASS), at("b", ok(true, "知らせ")), at("c", ok(false, "外側の知らせ"))), ["b", "知らせ", null]);
  for (const verdict of [blocked("理由"), blocked(null), { kind: "ignore" }, { kind: "unchanged" }] as const) assert.deepEqual(outcome(variants.same, at("a", verdict)), NOTHING);
  assert.deepEqual(outcome(variants.same, at("a", PASS)), NOTHING);
});

test("dropOutcome: ほかのウィンドウから運んだものは、落とせない理由をお知らせで出し、除いたものの知らせは動きに渡す", () => {
  const drop = variants.otherWindowDrop;
  assert.deepEqual(outcome(drop, at("a", blocked("理由"))), { kind: "refuse", title: "移せません", reason: "理由" });
  assert.deepEqual(outcome(drop, at("a", ok(false, "知らせ"))), ["a", "知らせ", { text: "知らせ", tone: "note" }]);
  assert.deepEqual(outcome(drop, at("a", ok(false))), ["a", null, null]);
  assert.deepEqual([outcome(drop, at("a", blocked(null))), outcome(drop, at("a", { kind: "ignore" })), outcome(drop, at("a", PASS))], [NOTHING, NOTHING, NOTHING]);
});

test("dropOutcome: ほかのウィンドウから運んだものの文は、受けた落とし先の外側の、このウィンドウで運んだときだけ受ける落とし先にも聞く（内側のものには聞かない）", () => {
  const drop = variants.otherWindowDrop;
  const inner = at("inner", ok(true, "内側の知らせ"), "local");
  assert.deepEqual(outcome(drop, inner, at("a", ok(true)), at("b", blocked("外側の理由"), "local")), ["a", null, { text: "外側の理由", tone: "error" }]);
  assert.deepEqual(outcome(drop, inner, at("a", ok(true, "知らせ")), at("b", ok(false, "外側の知らせ"), "local")), ["a", "知らせ", { text: "外側の知らせ", tone: "note" }]);
  // 外へ渡さない判断で止まれば、外側には聞かない
  assert.deepEqual(outcome(drop, at("a", ok(false)), at("b", blocked("外側の理由"), "local")), ["a", null, null]);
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
