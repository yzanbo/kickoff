import assert from "node:assert/strict";
import { test } from "vitest";
import type { Question } from "@shared/chat/approvalTypes";
import type { Attachment } from "@shared/chat/types";
import { matchDigitOf } from "@/foundation/ui/commands";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { conversationKeys } from "@/features/conversation/ui/keys";
import { OTHER } from "./questionAnswers";
import { currentOf, EMPTY_QUESTION_FORM, keyPick, NO_QUESTION_LIVE, questionDraftOf, questionFormOf, questionLiveOf, reduceQuestionForm, type QuestionForm, type QuestionFormAction, type QuestionFormContext } from "./questionForm";

const q = (question: string, multiSelect = false, previews = false): Question => ({
  question,
  header: "",
  multiSelect,
  options: ["A", "B", "C"].map((label) => ({ label, description: "", ...(previews ? { preview: `図 ${label}` } : {}) })),
});
const run = (ctx: QuestionFormContext, ...actions: QuestionFormAction[]): QuestionForm => actions.reduce((f, a) => reduceQuestionForm(f, a, ctx), EMPTY_QUESTION_FORM);
const stepped: QuestionFormContext = { questions: [q("一"), q("二", true), q("三")], stepped: true };
const all: QuestionFormContext = { ...stepped, stepped: false };
const outside = { inField: false };
const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test("questionForm: 1 問ずつなら、1 つ選ぶ質問で選択肢を選ぶと次へ。複数選ぶ質問・すべて並べるときは進まない", () => {
  const f = run(stepped, { type: "toggle", index: 0, label: "B" });
  assert.deepEqual(f.entries[0]?.selected, ["B"]);
  assert.equal(f.step, 1);
  const multi = run(stepped, { type: "step", index: 1 }, { type: "toggle", index: 1, label: "A" }, { type: "toggle", index: 1, label: "C" }, { type: "toggle", index: 1, label: "A" });
  assert.deepEqual(multi.entries[1]?.selected, ["C"]);
  assert.equal(multi.step, 1);
  assert.equal(run(all, { type: "toggle", index: 0, label: "B" }).step, 0);
  // 最後の質問では進まない
  assert.equal(currentOf(run(stepped, { type: "step", index: 2 }, { type: "toggle", index: 2, label: "A" }), 3), 2);
});

test("questionForm: その他は選んでも進まず、書いてから（文は位置ごとに残る）", () => {
  const f = run(stepped, { type: "toggle", index: 0, label: OTHER }, { type: "other", index: 0, text: "自由に" });
  assert.equal(f.step, 0);
  assert.deepEqual(f.entries[0]?.selected, [OTHER]);
  assert.equal(f.entries[0]?.other, "自由に");
});

test("questionForm: 添付を置いたら（ドラッグも）その他を選ぶ。1 つ選ぶ質問はほかを外し、複数選ぶ質問は足す", () => {
  const files = { attachments: [{ name: "a.png" } as Attachment], uploading: false };
  const single = run(stepped, { type: "toggle", index: 0, label: "A" }, { type: "step", index: 0 }, { type: "files", index: 0, files });
  assert.deepEqual(single.entries[0]?.selected, [OTHER]);
  const multi = run(stepped, { type: "toggle", index: 1, label: "A" }, { type: "files", index: 1, files });
  assert.deepEqual(multi.entries[1]?.selected, ["A", OTHER]);
  // 空にしたら選択はそのまま（添付だけ消える）
  const cleared = reduceQuestionForm(multi, { type: "files", index: 1, files: { attachments: [], uploading: false } }, stepped);
  assert.deepEqual(cleared.entries[1]?.selected, ["A", OTHER]);
  assert.deepEqual(cleared.entries[1]?.files?.attachments, []);
});

test("questionForm: たたんでも書いた文と添付と選択を残す。図を見ている選択肢は質問ごと", () => {
  const files = { attachments: [{ name: "a.png" } as Attachment], uploading: false };
  const f = run(all, { type: "other", index: 2, text: "メモ" }, { type: "files", index: 2, files }, { type: "peek", index: 0, label: "B" }, { type: "fold", folded: true }, { type: "fold", folded: false });
  assert.equal(f.entries[2]?.other, "メモ");
  assert.equal(f.entries[2]?.files, files);
  assert.equal(f.entries[0]?.peek, "B");
  assert.equal(f.entries[2]?.peek, null);
  // 同じ選択肢を見直しても同じ状態
  assert.equal(reduceQuestionForm(f, { type: "peek", index: 0, label: "B" }, all), f);
});

test("questionForm: 選択肢を選ぶキーの n 番目は 1 問ずつ・質問が 1 つのときだけ、いまの質問の n 番目の選択肢を選ぶ（書く欄・選択肢の外・どのキーでもないときは選ばない）", () => {
  const at1 = run(stepped, { type: "step", index: 1 });
  assert.deepEqual(keyPick(1, at1, stepped, outside), { type: "toggle", index: 1, label: "B" });
  assert.equal(keyPick(3, at1, stepped, outside), null);
  assert.equal(keyPick(-1, at1, stepped, outside), null);
  assert.equal(keyPick(0, at1, stepped, { inField: true }), null);
  assert.equal(keyPick(0, EMPTY_QUESTION_FORM, all, outside), null);
  const one: QuestionFormContext = { questions: [q("一", false, true)], stepped: false };
  assert.deepEqual(keyPick(2, EMPTY_QUESTION_FORM, one, outside), { type: "toggle", index: 0, label: "C" });
});

test("questionForm: 選択肢を選ぶキーは既定で 1〜9 の 9 つ（数字のキーの位置で何番目か。修飾キー付き・ほかのキーは合わない）", () => {
  const nth = (e: KeyInput) => matchDigitOf(e, conversationKeys.pickChoice, true);
  const digit = (n: number, mods: Partial<KeyInput> = {}) => key(String(n), { code: `Digit${n}`, ...mods });
  assert.equal(nth(digit(1)), 0);
  assert.equal(nth(digit(9)), 8);
  assert.equal(nth(digit(0)), -1);
  assert.equal(nth(key("a", { code: "KeyA" })), -1);
  assert.equal(nth(digit(1, { metaKey: true })), -1);
  assert.equal(nth(digit(1, { altKey: true })), -1);
  assert.equal(nth(digit(1, { shiftKey: true })), -1);
});

test("questionForm: 残す形は選択・文・アップロードできた添付・位置・たたんだかで、図を見ている選択肢とアップロードの途中は残さない", () => {
  const file = { id: "a1", name: "a.png" } as Attachment;
  const f = run(
    stepped,
    { type: "toggle", index: 0, label: "B" },
    { type: "files", index: 1, files: { attachments: [file], uploading: true } },
    { type: "other", index: 1, text: "メモ" },
    { type: "peek", index: 2, label: "C" },
    { type: "fold", folded: true },
  );
  const draft = questionDraftOf(f);
  assert.deepEqual(draft, {
    kind: "question",
    step: 1,
    folded: true,
    entries: [{ selected: ["B"], other: "", attachments: [] }, { selected: [OTHER], other: "メモ", attachments: [file] }, { selected: [], other: "", attachments: [] }],
  });
  // 開き直したら（画面を開いている間だけのものはない）、図を見ている選択肢もアップロードの途中もない状態で戻る
  const restored = questionFormOf(draft, NO_QUESTION_LIVE);
  assert.equal(restored.step, 1);
  assert.equal(restored.folded, true);
  assert.deepEqual(restored.entries[1], { selected: [OTHER], other: "メモ", files: { attachments: [file], uploading: false }, peek: null });
  assert.equal(restored.entries[2]?.peek, null);
  // 欄を作り直す間は、画面を開いている間だけのものを重ねる
  const live = questionLiveOf(f);
  assert.deepEqual(live, { peeks: [null, null, "C"], uploading: [false, true, false] });
  assert.deepEqual(questionFormOf(draft, live).entries[1]?.files, { attachments: [file], uploading: true });
  assert.deepEqual(questionFormOf(undefined, NO_QUESTION_LIVE), EMPTY_QUESTION_FORM);
});

test("questionForm: 残していた添付を欄に戻しただけでは「その他」を選び直さない（足した・アップロードし始めたときだけ選ぶ）", () => {
  const file = { id: "a1", name: "a.png" } as Attachment;
  // 複数選ぶ質問で添付してから「その他」を外した
  const unpicked = run(stepped, { type: "files", index: 1, files: { attachments: [file], uploading: false } }, { type: "toggle", index: 1, label: OTHER });
  assert.deepEqual(unpicked.entries[1]?.selected, []);
  const restored = questionFormOf(questionDraftOf(unpicked), NO_QUESTION_LIVE);
  const reported = reduceQuestionForm(restored, { type: "files", index: 1, files: { attachments: [file], uploading: false } }, stepped);
  assert.deepEqual(reported.entries[1]?.selected, []);
  const another = { id: "a2", name: "b.png" } as Attachment;
  assert.deepEqual(reduceQuestionForm(restored, { type: "files", index: 1, files: { attachments: [file, another], uploading: false } }, stepped).entries[1]?.selected, [OTHER]);
});
