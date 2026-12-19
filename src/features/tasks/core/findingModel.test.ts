import assert from "node:assert/strict";
import { test } from "vitest";
import { Invalid } from "@/foundation/core/errors";
import { FINDING_STATUSES } from "@shared/tasks/reviews";
import { AI_FINDING_MOVES, aiFindingMoveNotes, answerBodyOfTool, answerNoteOf, answerOfBody, checkAiFindingMove, chipOfInput, FROM_WONT_FIX_NEEDS_QUESTION, reopenEffectOf, reopenKindOf } from "./findingModel";

const ASK = { needs_human: true, question: "どちらで直しますか", options: [{ text: "コードを直す", recommended: true }, { text: ".md を直す" }] };

test("チップ: 省けば AI に任せてよい。人の判断が要るなら問いと選択肢が要り、おすすめは 1 つまで、「直さない」は選択肢に書けない", () => {
  assert.deepEqual(chipOfInput({}), { needsHuman: false, question: null, options: null, skipReason: null });
  assert.deepEqual(chipOfInput({ ...ASK, skip_reason: " いまのままで困らない " }), {
    needsHuman: true,
    question: "どちらで直しますか",
    options: [
      { text: "コードを直す", recommended: true },
      { text: ".md を直す", recommended: false },
    ],
    skipReason: "いまのままで困らない",
  });
  assert.throws(() => chipOfInput({ needs_human: true, question: "問い" }), /question）と選択肢（options/);
  assert.throws(() => chipOfInput({ needs_human: true, options: [{ text: "a" }] }), Invalid);
  assert.throws(() => chipOfInput({ ...ASK, options: [{ text: "a", recommended: true }, { text: "b", recommended: true }] }), /1 つだけ/);
  assert.throws(() => chipOfInput({ ...ASK, options: [{ text: "直す" }, { text: "直さない: 速さで困らない" }] }), /skip_reason/);
});

test("未対応へ戻す: 人は ☑ を付けて答えを消しチップはそのまま。AI は見送りからなら人の判断が要る・☑ なし、レビュー中は書き直し、ほかは訂正で答えを残す", () => {
  assert.deepEqual(
    [reopenKindOf("user", "wont_fix", true), reopenKindOf("ai", "wont_fix", false), reopenKindOf("ai", "fixed", true), reopenKindOf("ai", "fixed", false)],
    ["user", "from_wont_fix", "re_report", "correction"],
  );
  assert.deepEqual(reopenEffectOf("user", {}), { selected: true, clearAnswer: true, chip: undefined });
  assert.deepEqual(reopenEffectOf("correction", { needs_human: true }), { selected: true, clearAnswer: false, chip: undefined });
  // 再指摘は新しく書いたのと同じ（AI に任せてよいなら ☑、人の判断が要るなら ☑ なし）
  assert.deepEqual(reopenEffectOf("re_report", {}), { selected: true, clearAnswer: true, chip: chipOfInput({}) });
  assert.deepEqual(reopenEffectOf("re_report", ASK), { selected: false, clearAnswer: true, chip: chipOfInput(ASK) });
  // 見送りからは、問いと選択肢がなければ断り、needs_human を省いても人の判断が要るにする
  assert.throws(() => reopenEffectOf("from_wont_fix", {}), (e: Error) => e.message === FROM_WONT_FIX_NEEDS_QUESTION);
  const fromSkip = reopenEffectOf("from_wont_fix", { question: "前は直さないと決めましたが、3 秒かかります。直しますか？", options: [{ text: "直す" }] });
  assert.deepEqual([fromSkip.selected, fromSkip.clearAnswer, fromSkip.chip?.needsHuman], [false, true, true]);
});

test("AI が変えられる状態の組: 全部の組を書き、同じ状態は same。見送り → 修正済みは人だけで、AI には未対応へ戻す道を添えて断る。ツールの説明の限りも表から作る", () => {
  for (const from of FINDING_STATUSES) {
    for (const to of FINDING_STATUSES) assert.equal(AI_FINDING_MOVES[from][to] === "same", from === to, `${from} → ${to}`);
  }
  assert.throws(() => checkAiFindingMove("wont_fix", "fixed"), /^Error: 「見送り」の指摘を「修正済み」にできるのは人だけです（直すなら、finding_status: open で「人の判断が要る」にして未対応に戻し/);
  assert.throws(() => checkAiFindingMove("wont_fix", "fixed"), Invalid);
  // 人の判断が要るにして戻す道（reopenEffectOf の from_wont_fix）と、修正済みからの訂正・再指摘は AI もできる
  for (const [from, to] of [["wont_fix", "open"], ["fixed", "open"], ["open", "fixed"], ["open", "wont_fix"], ["open", "open"]] as const) checkAiFindingMove(from, to);
  assert.deepEqual(aiFindingMoveNotes("wont_fix"), ["人に頼まれたときだけ"]);
  assert.deepEqual(aiFindingMoveNotes("fixed"), ["見送りの指摘からは人だけ。直すなら、finding_status: open で「人の判断が要る」にして未対応に戻し、人の答えを受けてから直す"]);
  assert.deepEqual(aiFindingMoveNotes("open"), []);
});

test("答え: 選択肢は選択肢の中だけ・「そのほか」は空でない文。AI のツールは 1 から数え、選択肢の数 + 1 が「直さない」。経緯にはチャットでと添える", () => {
  const f = { options: [{ text: "コードを直す", recommended: true }], skip_reason: "困らない" };
  const at = "2026-12-01T00:00:00.000Z";
  assert.deepEqual(answerOfBody(f, { kind: "option", option: 0 }, "screen", at), { kind: "option", option: 0, text: null, via: "screen", answered_at: at });
  assert.deepEqual(answerOfBody(f, { kind: "other", text: " 両方直す " }, "chat", at), { kind: "other", option: null, text: "両方直す", via: "chat", answered_at: at });
  assert.throws(() => answerOfBody(f, { kind: "option", option: 1 }, "screen", at), /選択肢がこの指摘にありません/);
  assert.throws(() => answerOfBody({ options: null }, { kind: "option", option: 0 }, "screen", at), Invalid);
  assert.throws(() => answerOfBody(f, { kind: "other", text: "  " }, "screen", at), /そのほか/);

  assert.deepEqual(answerBodyOfTool(f, { answer_option: 1 }), { kind: "option", option: 0 });
  assert.deepEqual(answerBodyOfTool(f, { answer_option: 2 }), { kind: "skip" });
  assert.deepEqual(answerBodyOfTool(f, { answer_text: "両方" }), { kind: "other", text: "両方" });
  assert.throws(() => answerBodyOfTool(f, { answer_option: 3 }), /1〜2/);
  assert.throws(() => answerBodyOfTool(f, { answer_option: 1, answer_text: "x" }), /どちらか 1 つ/);
  assert.throws(() => answerBodyOfTool(f, {}), /answer_option か answer_text/);

  assert.equal(answerNoteOf(f, answerOfBody(f, { kind: "option", option: 0 }, "chat", at)), "コードを直す（チャットで）");
  assert.equal(answerNoteOf(f, answerOfBody(f, { kind: "skip" }, "screen", at)), "直さない: 困らない");
});
