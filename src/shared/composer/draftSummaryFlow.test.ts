import assert from "node:assert/strict";
import { test } from "vitest";
import { ASK_TEXT_MAX_CHARS } from "@shared/ai/contract";
import { arrivalAction, DRAFT_SUMMARY_TEXTS, locateSource, summaryBlockReason, summaryTarget } from "./draftSummaryFlow";

test("summaryTarget: 選んでいればその範囲、空白だけか選んでいなければ全体、全体も空白だけなら null", () => {
  assert.deepEqual(summaryTarget("あいう えお", { start: 1, end: 3 }), { start: 1, end: 3, text: "いう" });
  // 逆向きに選んでも同じ範囲
  assert.deepEqual(summaryTarget("あいう えお", { start: 3, end: 1 }), { start: 1, end: 3, text: "いう" });
  assert.deepEqual(summaryTarget("あいう えお", { start: 2, end: 2 }), { start: 0, end: 6, text: "あいう えお" });
  assert.deepEqual(summaryTarget("あい  う", { start: 2, end: 4 }), { start: 0, end: 5, text: "あい  う" });
  assert.equal(summaryTarget(" \n ", { start: 0, end: 0 }), null);
});

test("locateSource: 同じ位置 → ちょうど 1 回だけある所 → なければ null", () => {
  // 同じ位置に同じ文（同じ文がほかにもあっても、同じ位置を選ぶ）
  assert.deepEqual(locateSource("ab ab", { start: 3, text: "ab" }), { start: 3, end: 5 });
  // 前に書き足して位置がずれた（1 回だけある）
  assert.deepEqual(locateSource("前置き。直して", { start: 0, text: "直して" }), { start: 4, end: 7 });
  // ずれて 2 回以上ある・なくなった・空
  assert.equal(locateSource("x ab ab", { start: 0, text: "ab" }), null);
  assert.equal(locateSource("書き換えた", { start: 0, text: "直して" }), null);
  assert.equal(locateSource("", { start: 0, text: "" }), null);
});

test("summaryBlockReason: 聞けない AI・空・上限ちょうどは通し 1 字超えると止める", () => {
  const at = (n: number) => ({ start: 0, end: n, text: "あ".repeat(n) });
  assert.equal(summaryBlockReason({ target: at(1), askable: false, providerLabel: "Cursor" }), DRAFT_SUMMARY_TEXTS.notAskable("Cursor"));
  assert.equal(summaryBlockReason({ target: null, askable: true, providerLabel: "Claude Code" }), DRAFT_SUMMARY_TEXTS.empty);
  assert.equal(summaryBlockReason({ target: at(ASK_TEXT_MAX_CHARS), askable: true, providerLabel: "Claude Code" }), null);
  const over = summaryBlockReason({ target: at(ASK_TEXT_MAX_CHARS + 1), askable: true, providerLabel: "Claude Code" });
  assert.equal(over, "文が長すぎて要約できません（60,001 字。60,000 字まで）。範囲を選べば、その分だけ要約できます");
});

test("summaryBlockReason: 長い文でも、上限より短い範囲を選んでいれば押せる（押せるかは選んだ範囲の長さで決める）", () => {
  const long = "あ".repeat(ASK_TEXT_MAX_CHARS + 10);
  const reason = (selection: { start: number; end: number }) => summaryBlockReason({ target: summaryTarget(long, selection), askable: true, providerLabel: "Claude Code" });
  assert.equal(reason({ start: 5, end: 105 }), null);
  assert.equal(reason({ start: 0, end: 0 }), DRAFT_SUMMARY_TEXTS.tooLong(ASK_TEXT_MAX_CHARS + 10));
});

test("arrivalAction: 変わった・確かめる・見ていない・打っていた（スマホ）・変換中の順に決める", () => {
  const base = { located: true, autoReplace: true, looking: true, composing: false, holdIfTyped: false, typedSince: false };
  assert.equal(arrivalAction(base), "apply");
  assert.equal(arrivalAction({ ...base, located: false }), "propose_changed");
  assert.equal(arrivalAction({ ...base, located: false, autoReplace: false }), "propose_changed");
  assert.equal(arrivalAction({ ...base, autoReplace: false }), "propose");
  assert.equal(arrivalAction({ ...base, looking: false }), "propose");
  // 変換中は入れない（終わるのを待つ）
  assert.equal(arrivalAction({ ...base, composing: true }), "wait");
  assert.equal(arrivalAction({ ...base, composing: true, looking: false }), "propose");
  // スマホ: 頼んでから打っていたら案で待つ（打っていなければすぐ入れる）
  assert.equal(arrivalAction({ ...base, holdIfTyped: true, typedSince: true }), "propose");
  assert.equal(arrivalAction({ ...base, holdIfTyped: true, typedSince: false }), "apply");
  // パソコンは打っていてもすぐ入れる（キャレットを戻す）
  assert.equal(arrivalAction({ ...base, typedSince: true }), "apply");
});
