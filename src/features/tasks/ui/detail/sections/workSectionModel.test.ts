import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { designNoteOf, flowProgressOf, outcomeHeadOf, sectionHeadOf, specNoteOf, WORK_SECTIONS, workSectionOpens, type FlowMark, type SectionFacts, type WorkSection } from "./workSectionModel";

const countsOf = (specOpen = 0, specFix = 0) => ({ spec: { open: specOpen, fixTotal: specFix }, impl: { open: 0, fixTotal: 0 } });
const openIn = (state: TaskState, counts = countsOf()) => WORK_SECTIONS.filter((s) => workSectionOpens(s, state, counts));
const DONE: SectionFacts = { filled: true, finished: true, left: 0, fixing: false };
const EMPTY: SectionFacts = { filled: false, finished: false, left: 0, fixing: false };
const UNREAD: SectionFacts = { filled: null, finished: null, left: 0, fixing: false };
const NOTE = { text: "2/2", tone: "plain" as const };
const markOf = (section: WorkSection, state: TaskState, facts: SectionFacts) => sectionHeadOf(section, state, facts, NOTE).mark;
/** 仕様〜レビュー修正が同じ中身のときの、7 つの欄の印（最後は「完了」） */
const marksIn = (state: TaskState, facts = DONE) => WORK_SECTIONS.map((s) => (s === "done" ? outcomeHeadOf(s, state).mark : markOf(s, state, facts)));

/** 印を 1 文字で書いた、7 つの欄（仕様・仕様レビュー・設計・実装・実装後レビュー・レビュー修正・完了）と「取消」 */
const SIGNS: Record<FlowMark, string> = { current: "●", todo: "○", left: "!", unfinished: "–", done: "✓", skipped: "-", cancelled: "×", off: "o" };

test("初めに開く欄: いまの作業の欄だけ（修正のあいだは指摘と修正の 2 つ）。完了確認から後はどれも開かない", () => {
  const expected: Record<TaskState, readonly string[]> = {
    spec_writing: ["spec"],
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

test("印: 19 の状態で、いまの作業は ●・前の終えた欄は ✓・後ろの欄は ○。右端は「取消」", () => {
  const expected: Record<TaskState, string> = {
    spec_writing: "●○○○○○○o",
    spec_reviewing: "✓●○○○○○o",
    spec_review_checking: "✓●○○○○○o",
    spec_review_fixing: "✓●○○○○○o",
    spec_review_fixed: "✓●○○○○○o",
    design_writing: "✓✓●○○○○o",
    design_checking: "✓✓●○○○○o",
    impl_waiting: "✓✓✓●○○○o",
    impl_step_writing: "✓✓✓●○○○o",
    implementing: "✓✓✓●○○○o",
    impl_review_waiting: "✓✓✓✓●○○o",
    impl_reviewing: "✓✓✓✓●○○o",
    impl_review_checking: "✓✓✓✓●○○o",
    impl_review_fix_step_writing: "✓✓✓✓✓●○o",
    impl_review_fixing: "✓✓✓✓✓●○o",
    impl_review_fixed: "✓✓✓✓✓●○o",
    done_checking: "✓✓✓✓✓✓●o",
    done: "✓✓✓✓✓✓✓o",
    cancelled: "✓✓✓✓✓✓–×",
  };
  for (const state of TASK_STATES) {
    const marks = [...marksIn(state), outcomeHeadOf("cancelled", state).mark];
    assert.equal(marks.map((m) => (m === null ? "?" : SIGNS[m])).join(""), expected[state], state);
  }
});

test("過ぎた欄の印: 残りがあれば「やり残しあり」（取消では「終えていない」）・終えた中身がなければ「飛ばした」・まだ読めていなければ出さない", () => {
  const left: SectionFacts = { ...DONE, left: 2 };
  assert.equal(markOf("spec_review", "implementing", left), "left");
  assert.equal(markOf("spec_review", "cancelled", left), "unfinished");
  // 中断しただけのレビュー・空のリストだけの実装も、終えた中身がない
  assert.equal(markOf("spec_review", "implementing", { ...EMPTY, filled: true }), "skipped");
  assert.equal(markOf("design", "implementing", EMPTY), "skipped");
  assert.equal(markOf("design", "implementing", UNREAD), null);
  // まだ来ていない欄といまの作業の欄は、中身によらない
  assert.equal(markOf("impl_review", "implementing", left), "todo");
  assert.equal(markOf("impl", "implementing", UNREAD), "current");
});

test("直しているあいだ: 直す指摘が残るレビューの欄も「いまの作業」（修正済みでも）。ほかの状態では、残りがあっても「やり残しあり」", () => {
  const fixing: SectionFacts = { filled: true, finished: true, left: 1, fixing: true };
  for (const state of ["impl_review_fix_step_writing", "impl_review_fixing", "impl_review_fixed"] as const) {
    assert.deepEqual([markOf("spec_review", state, fixing), markOf("impl_review", state, fixing), markOf("review_fix", state, DONE)], ["current", "current", "current"], state);
    assert.equal(markOf("impl_review", state, { ...fixing, fixing: false }), "left", state);
  }
  assert.equal(markOf("impl_review", "done_checking", fixing), "left");
});

test("「完了」と「取消」の見出しは、状態だけで決まる（note がないのは、部品が日時を出す）", () => {
  const head = (section: "done" | "cancelled", state: TaskState) => {
    const { mark, note, faded } = outcomeHeadOf(section, state);
    return [mark, note?.text ?? null, faded];
  };
  assert.deepEqual([head("done", "implementing"), head("cancelled", "implementing")], [["todo", "まだです", true], ["off", "–", true]]);
  assert.deepEqual([head("done", "done_checking"), head("cancelled", "done_checking")], [["current", "確認待ち", false], ["off", "–", true]]);
  assert.deepEqual([head("done", "done"), head("cancelled", "done")], [["done", null, false], ["off", "–", true]]);
  assert.deepEqual([head("done", "cancelled"), head("cancelled", "cancelled")], [["unfinished", "なし", true], ["cancelled", null, false]]);
});

test("右上の数: 済んだ欄 / 飛ばした欄を引いた全体。やり残しは全体にだけ入れ、読めていない欄があれば出さず、取消では「取消」", () => {
  assert.equal(flowProgressOf(marksIn("spec_writing"), "spec_writing"), "0 / 7");
  assert.equal(flowProgressOf(marksIn("done"), "done"), "7 / 7");
  assert.equal(flowProgressOf(["done", "left", "skipped", "current", "todo", "todo", "todo"], "implementing"), "1 / 6");
  assert.equal(flowProgressOf(["done", null, "done", "current", "todo", "todo", "todo"], "implementing"), null);
  assert.equal(flowProgressOf(marksIn("cancelled", UNREAD), "cancelled"), "取消");
});

test("中身がない欄: 過ぎていれば「なし」、まだなら「まだありません」を薄く。いまの作業の欄は薄くしない。読み終わるまでは何も出さない", () => {
  const head = (section: WorkSection, facts: SectionFacts) => {
    const { note, faded } = sectionHeadOf(section, "impl_waiting", facts, NOTE);
    return [note?.text ?? null, faded];
  };
  assert.deepEqual(head("design", EMPTY), ["なし", true]);
  assert.deepEqual(head("impl", EMPTY), ["まだありません", false]);
  assert.deepEqual(head("impl_review", EMPTY), ["まだありません", true]);
  assert.deepEqual(head("design", UNREAD), [null, false]);
  assert.deepEqual(head("impl", DONE), ["2/2", false]);
});

test("仕様と設計の右の文: 書いているあいだは作成中、設計確認は確認待ち、済めばファイルの名前", () => {
  assert.deepEqual([specNoteOf("spec_writing", "一覧.md")?.text, specNoteOf("implementing", "一覧.md")?.text, specNoteOf("implementing", null)], ["作成中", "一覧.md", null]);
  assert.equal(designNoteOf("design_writing", null)?.text, "作成中");
  assert.equal(designNoteOf("design_checking", "設計.md")?.text, "確認待ち");
  assert.equal(designNoteOf("implementing", "設計.md")?.text, "設計.md");
  assert.equal(designNoteOf("implementing", null), null);
});
