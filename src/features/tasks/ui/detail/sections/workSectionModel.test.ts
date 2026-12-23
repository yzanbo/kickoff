import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { designNoteOf, sectionHeadOf, WORK_SECTIONS, workSectionOpens, type SectionFacts } from "./workSectionModel";

const countsOf = (specOpen = 0, specFix = 0) => ({ spec: { open: specOpen, fixTotal: specFix }, impl: { open: 0, fixTotal: 0 } });
const openIn = (state: TaskState, counts = countsOf()) => WORK_SECTIONS.filter((s) => workSectionOpens(s, state, counts));
const DONE: SectionFacts = { filled: true, finished: true, left: 0 };
const EMPTY: SectionFacts = { filled: false, finished: false, left: 0 };
const NOTE = { text: "2/2", tone: "plain" as const };
/** 全部の欄が同じ中身のときの、見出しの印 */
const marksIn = (state: TaskState, facts = DONE) => WORK_SECTIONS.map((s) => sectionHeadOf(s, state, facts, NOTE).mark);

test("初めに開く欄: いまの作業の欄だけ（修正のあいだは指摘と修正の 2 つ）。仕様作成と、完了確認から後はどれも開かない", () => {
  const expected: Record<TaskState, readonly string[]> = {
    spec_writing: [],
    spec_reviewing: ["spec_review"],
    spec_review_checking: ["spec_review"],
    spec_review_fixing: ["spec_review"],
    spec_review_fixed: ["spec_review"],
    design_writing: ["design"],
    design_checking: ["design"],
    impl_waiting: ["impl"],
    impl_step_writing: ["impl"],
    implementing: ["impl"],
    impl_review_waiting: ["impl_review"],
    impl_reviewing: ["impl_review"],
    impl_review_checking: ["impl_review"],
    impl_review_fix_step_writing: ["impl_review", "review_fix"],
    impl_review_fixing: ["impl_review", "review_fix"],
    impl_review_fixed: ["impl_review", "review_fix"],
    done_checking: [],
    done: [],
    cancelled: [],
  };
  for (const state of TASK_STATES) assert.deepEqual(openIn(state), expected[state], state);
});

test("仕様レビューの残りがあるとき: 実装後レビュー確認では未対応、修正のあいだは直す指摘に入っていれば、仕様レビューの欄も開く", () => {
  assert.deepEqual(openIn("impl_review_checking", countsOf(2)), ["spec_review", "impl_review"]);
  assert.deepEqual(openIn("impl_review_fixing", countsOf(2)), ["impl_review", "review_fix"]);
  assert.deepEqual(openIn("impl_review_fixing", countsOf(0, 1)), ["spec_review", "impl_review", "review_fix"]);
  assert.deepEqual(openIn("implementing", countsOf(2)), ["impl"]);
});

test("印: いまの作業の欄に「いまの作業」、それより前の終えた欄に「済み」。後ろの欄には付けない（仕様へ戻ると、後ろの欄の印は消える）", () => {
  assert.deepEqual(marksIn("spec_writing"), [null, null, null, null, null]);
  assert.deepEqual(marksIn("spec_reviewing"), ["current", null, null, null, null]);
  assert.deepEqual(marksIn("design_checking"), ["done", "current", null, null, null]);
  assert.deepEqual(marksIn("implementing"), ["done", "done", "current", null, null]);
  assert.deepEqual(marksIn("impl_review_checking"), ["done", "done", "done", "current", null]);
  assert.deepEqual(marksIn("impl_review_fixing"), ["done", "done", "done", "done", "current"]);
  for (const state of ["done_checking", "done", "cancelled"] as const) assert.deepEqual(marksIn(state), ["done", "done", "done", "done", "done"], state);
});

test("済みの印は、残りがある・終えた中身がない欄には付けない", () => {
  assert.equal(sectionHeadOf("spec_review", "implementing", { filled: true, finished: true, left: 1 }, NOTE).mark, null);
  assert.equal(sectionHeadOf("spec_review", "implementing", { filled: true, finished: false, left: 0 }, NOTE).mark, null);
});

test("中身がない欄: 過ぎていれば「なし」、まだなら「まだありません」を薄く。いまの作業の欄は薄くしない。読み終わるまでは何も出さない", () => {
  const head = (section: (typeof WORK_SECTIONS)[number], facts: SectionFacts) => {
    const { note, faded } = sectionHeadOf(section, "impl_waiting", facts, NOTE);
    return [note?.text ?? null, faded];
  };
  assert.deepEqual(head("design", EMPTY), ["なし", true]);
  assert.deepEqual(head("impl", EMPTY), ["まだありません", false]);
  assert.deepEqual(head("impl_review", EMPTY), ["まだありません", true]);
  assert.deepEqual(head("design", { ...EMPTY, filled: null }), [null, false]);
  assert.deepEqual(head("impl", DONE), ["2/2", false]);
});

test("designNoteOf: 設計中は作成中、設計確認は確認待ち、済めば設計書の名前", () => {
  assert.equal(designNoteOf("design_writing", null)?.text, "作成中");
  assert.equal(designNoteOf("design_checking", "設計.md")?.text, "確認待ち");
  assert.equal(designNoteOf("implementing", "設計.md")?.text, "設計.md");
  assert.equal(designNoteOf("implementing", null), null);
});
