import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_PHASES } from "@shared/chat/chatTask";
import { makeCandidateItem, makePendingFolder, makeTaskBoard, makeTaskSummary } from "@shared/tasks/testing";
import { boardView, candidateCount, candidatesInFolder, isEmptyView, phaseOpenByDefault, phaseTaskCount, taskCount, withCandidateItem, withoutCandidateItem, withoutTask, withTask } from "./boardModel";

const board = makeTaskBoard({
  tasks: [
    makeTaskSummary(3, { state: "implementing" }),
    makeTaskSummary(1, { state: "spec_writing" }),
    makeTaskSummary(2, { state: "spec_writing" }),
    makeTaskSummary(4, { state: "done" }),
  ],
  candidates: [
    makeCandidateItem("直下.md"),
    makeCandidateItem("案/a.md"),
    makeCandidateItem("案/b.md", { state: "done", state_changed_at: "2026-12-02T00:00:00Z" }),
    makeCandidateItem("やめた.md", { state: "cancelled", cancel_reason: "要らない" }),
  ],
  candidate_headings: ["空の見出し", "案"],
});

test("一覧のまとめ方: タスク候補は直下・見出し（候補のない見出しも）・済んだ / やめた候補に分け、タスクは大グループと状態の順にまとめる", () => {
  const view = boardView(board, null);
  assert.deepEqual(view.candidates?.loose.map((i) => i.path), ["直下.md"]);
  assert.deepEqual(
    view.candidates?.headings.map((h) => [h.heading, h.items.map((i) => i.path)]),
    [
      ["空の見出し", []],
      ["案", ["案/a.md"]],
    ],
  );
  assert.deepEqual(view.candidates?.closed.map((i) => i.path), ["案/b.md", "やめた.md"]);
  // タスクのない大グループ（レビュー・取消）と状態（実装待ちなど）は出さず、中の並びはコアの返した順のまま
  assert.deepEqual(
    view.phases.map((p) => [p.phase, p.states.map((g) => [g.state, g.tasks.map((t) => t.number)])]),
    [
      ["spec", [["spec_writing", [1, 2]]]],
      ["impl", [["implementing", [3]]]],
      ["done", [["done", [4]]]],
    ],
  );
  assert.deepEqual(view.phases.map(phaseTaskCount), [2, 1, 1]);
  // タブの件数: タスクは完了も数え、候補は済んだもの・やめたものを除く
  assert.deepEqual([taskCount(view), candidateCount(view)], [4, 2]);
  assert.equal(isEmptyView(view), false);
});

test("一覧のまとめ方: 大グループの中の状態は流れの順（コアの返した順によらない）。件数は中の状態の合計", () => {
  const view = boardView(
    makeTaskBoard({
      tasks: [
        makeTaskSummary(5, { state: "impl_review_fixed" }),
        makeTaskSummary(6, { state: "impl_review_waiting" }),
        makeTaskSummary(7, { state: "impl_review_checking" }),
        makeTaskSummary(8, { state: "impl_review_waiting" }),
      ],
    }),
    null,
  );
  assert.deepEqual(
    view.phases.map((p) => [p.phase, p.states.map((g) => [g.state, g.tasks.map((t) => t.number)])]),
    [
      [
        "review",
        [
          ["impl_review_waiting", [6, 8]],
          ["impl_review_checking", [7]],
          ["impl_review_fixed", [5]],
        ],
      ],
    ],
  );
  assert.deepEqual(view.phases.map(phaseTaskCount), [4]);
});

test("一覧のまとめ方: 検索の間は当たったものだけ出し、当たりのない見出し・まとまりは出さない", () => {
  const view = boardView(board, { tasks: [2], candidates: ["案/b.md"] });
  assert.deepEqual(view.candidates?.loose, []);
  assert.deepEqual(view.candidates?.headings, []);
  assert.deepEqual(view.candidates?.closed.map((i) => i.path), ["案/b.md"]);
  assert.deepEqual(view.phases.map((p) => [p.phase, p.states.map((g) => [g.state, g.tasks.map((t) => t.number)])]), [["spec", [["spec_writing", [2]]]]]);
  const none = boardView(board, { tasks: [], candidates: [] });
  assert.equal(none.candidates, null);
  assert.deepEqual([taskCount(none), candidateCount(none)], [0, 0]);
  assert.equal(isEmptyView(none), true);
});

test("一覧のまとめ方: 候補もフォルダもなくても、検索でなければタスク候補は空のまとまりにする（null は当たりがないときだけ）", () => {
  const view = boardView(makeTaskBoard({ tasks: [makeTaskSummary(1)] }), null);
  assert.deepEqual(view.candidates, { loose: [], headings: [], closed: [] });
  assert.equal(isEmptyView(view), false);
  assert.equal(isEmptyView(boardView(makeTaskBoard(), null)), true);
});

test("フォルダの中のタスク候補の数: 入れ子の中と完了・取消も数え、名前の頭が同じだけのフォルダは数えない", () => {
  const folders = makeTaskBoard({
    candidates: [makeCandidateItem("案/a.md"), makeCandidateItem("案/中/b.md"), makeCandidateItem("案/c.md", { state: "done" }), makeCandidateItem("案2/d.md"), makeCandidateItem("e.md")],
  });
  assert.equal(candidatesInFolder(folders, "案"), 3);
  assert.equal(candidatesInFolder(folders, "案/中"), 1);
  assert.equal(candidatesInFolder(folders, "空"), 0);
});

test("一覧のまとめ方: 取り込み待ちはいちばん上に全部出し、検索の間は番号・名前・フォルダの名前で絞る（コアの検索に入らないため）", () => {
  const withPending = makeTaskBoard({ pending: [makePendingFolder("0083_【仕様済】移したもの"), makePendingFolder("0005_控えあり")] });
  assert.deepEqual(boardView(withPending, null).pending.map((p) => p.number), [83, 5]);
  assert.equal(isEmptyView(boardView(withPending, null)), false);
  const none = { tasks: [], candidates: [] };
  assert.deepEqual(boardView(withPending, none, ["83"]).pending.map((p) => p.number), [83]);
  assert.deepEqual(boardView(withPending, none, ["仕様済"]).pending.map((p) => p.number), [83]);
  assert.deepEqual(boardView(withPending, none, ["控え"]).pending.map((p) => p.number), [5]);
  assert.equal(isEmptyView(boardView(withPending, none, ["ない"])), true);
});

test("大グループは、完了・取消だけはじめ畳む", () => {
  assert.deepEqual(TASK_PHASES.filter((phase) => !phaseOpenByDefault(phase)), ["done", "cancelled"]);
});

test("一覧の値を直す: タスクは番号で置き換えて並べ直し、消したら外す", () => {
  const moved = withTask(board, makeTaskSummary(1, { state: "implementing" }));
  assert.deepEqual(moved.tasks.map((t) => t.number), [2, 1, 3, 4]);
  const added = withTask(board, makeTaskSummary(9));
  assert.deepEqual(added.tasks.map((t) => t.number), [1, 2, 9, 3, 4]);
  assert.deepEqual(withoutTask(board, 3).tasks.map((t) => t.number), [1, 2, 4]);
  // ないタスクを外しても同じ値のまま（店が描き直さない）
  assert.equal(withoutTask(board, 99), board);
});

test("一覧の値を直す: 候補はパスで置き換え、新しい候補は後ろへ足し、新しい見出しも足す", () => {
  const done = withCandidateItem(board, makeCandidateItem("直下.md", { state: "done" }));
  assert.equal(done.candidates[0]?.state, "done");
  assert.equal(done.candidates.length, board.candidates.length);
  const added = withCandidateItem(board, makeCandidateItem("新しい/c.md"));
  assert.equal(added.candidates.at(-1)?.path, "新しい/c.md");
  assert.deepEqual(added.candidate_headings, ["空の見出し", "案", "新しい"]);
  const removed = withoutCandidateItem(board, "案/a.md");
  assert.deepEqual(removed.candidates.map((i) => i.path), ["直下.md", "案/b.md", "やめた.md"]);
  assert.deepEqual(removed.candidate_headings, board.candidate_headings);
  assert.equal(withoutCandidateItem(board, "ない.md"), board);
});
