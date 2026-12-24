import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_PHASES } from "@shared/chat/chatTask";
import { makeCandidateItem, makePendingFolder, makeTaskBoard, makeTaskSummary } from "@shared/tasks/testing";
import { allCandidates, boardView, candidateCount, candidatesInFolder, isEmptyView, phaseOpenByDefault, phaseTaskCount, taskCount, withCandidateFolder, withCandidateItem, withMovedCandidates, withoutCandidateItem, withoutTask, withTask } from "./boardModel";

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

test("一覧のまとめ方: タスク候補は直下・フォルダ（候補のないフォルダも）・済んだ / やめた候補に分け、タスクは大グループと状態の順にまとめる", () => {
  const view = boardView(board, null);
  assert.deepEqual(view.candidates?.items.map((i) => i.path), ["直下.md"]);
  assert.deepEqual(
    view.candidates?.folders.map((f) => [f.heading, f.items.map((i) => i.path)]),
    [
      ["案", ["案/a.md"]],
      ["空の見出し", []],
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

test("タスク候補の木: フォルダは入れ子で、どの階層もフォルダが先・名前の順（数は数として）。件数は中のフォルダの分も含み、候補は 1 回だけ数える", () => {
  const nested = makeTaskBoard({
    candidates: ["画面/案10.md", "z.md", "画面/ボタン/色.md", "画面/案2.md", "a.md", "画面/ボタン/奥/形.md"].map((p) => makeCandidateItem(p)),
    candidate_headings: ["空", "画面/ボタン/空"],
  });
  const view = boardView(nested, null);
  assert.deepEqual(view.candidates?.items.map((i) => i.path), ["a.md", "z.md"]);
  const [screen, empty] = view.candidates?.folders ?? [];
  assert.deepEqual([screen?.name, screen?.count, empty?.name, empty?.count], ["画面", 4, "空", 0]);
  assert.deepEqual(screen?.items.map((i) => i.name), ["案2", "案10"]);
  const button = screen?.folders[0];
  assert.deepEqual([button?.heading, button?.name, button?.count], ["画面/ボタン", "ボタン", 2]);
  assert.deepEqual(button?.folders.map((f) => [f.heading, f.count]).sort(), [["画面/ボタン/奥", 1], ["画面/ボタン/空", 0]].sort());
  assert.equal(candidateCount(view), 6);
  // 検索の間は、当たった候補の親のフォルダだけを途中から補って出す
  const found = boardView(nested, { tasks: [], candidates: ["画面/ボタン/奥/形.md"] });
  assert.deepEqual(found.candidates?.folders.map((f) => [f.heading, f.folders.map((g) => [g.heading, g.folders.map((h) => h.heading)])]), [["画面", [["画面/ボタン", ["画面/ボタン/奥"]]]]]);
  assert.equal(candidateCount(found), 1);
});

test("済んだ候補・やめた候補は、フォルダの木の上から順に平らに並べる", () => {
  const closed = ["b.md", "画面/奥/c.md", "画面/a.md"].map((p) => makeCandidateItem(p, { state: "done" }));
  const view = boardView(makeTaskBoard({ candidates: [...closed, makeCandidateItem("開.md"), makeCandidateItem("画面/開.md")], candidate_headings: ["画面", "画面/奥"] }), null);
  assert.deepEqual(view.candidates?.closed.map((i) => i.path), ["画面/奥/c.md", "画面/a.md", "b.md"]);
  assert.equal(candidateCount(view), 2);
  assert.deepEqual(view.candidates && allCandidates(view.candidates).map((i) => i.path), ["画面/開.md", "開.md", "画面/奥/c.md", "画面/a.md", "b.md"]);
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

test("一覧のまとめ方: 検索の間は当たったものだけ出し、当たりのないフォルダ・まとまりは出さない", () => {
  const view = boardView(board, { tasks: [2], candidates: ["案/b.md"] });
  assert.deepEqual(view.candidates?.items, []);
  assert.deepEqual(view.candidates?.folders, []);
  assert.deepEqual(view.candidates?.closed.map((i) => i.path), ["案/b.md"]);
  assert.deepEqual(view.phases.map((p) => [p.phase, p.states.map((g) => [g.state, g.tasks.map((t) => t.number)])]), [["spec", [["spec_writing", [2]]]]]);
  const none = boardView(board, { tasks: [], candidates: [] });
  assert.equal(none.candidates, null);
  assert.deepEqual([taskCount(none), candidateCount(none)], [0, 0]);
  assert.equal(isEmptyView(none), true);
});

test("一覧のまとめ方: 候補もフォルダもなくても、検索でなければタスク候補は空のまとまりにする（null は当たりがないときだけ）", () => {
  const view = boardView(makeTaskBoard({ tasks: [makeTaskSummary(1)] }), null);
  assert.deepEqual(view.candidates, { items: [], folders: [], closed: [] });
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

test("一覧の値を直す: 候補はパスで置き換え、新しい候補は後ろへ足し、新しいフォルダも途中のフォルダと一緒に足す", () => {
  const done = withCandidateItem(board, makeCandidateItem("直下.md", { state: "done" }));
  assert.equal(done.candidates[0]?.state, "done");
  assert.equal(done.candidates.length, board.candidates.length);
  const added = withCandidateItem(board, makeCandidateItem("新しい/c.md"));
  assert.equal(added.candidates.at(-1)?.path, "新しい/c.md");
  assert.deepEqual(added.candidate_headings, ["空の見出し", "案", "新しい"]);
  assert.deepEqual(withCandidateItem(board, makeCandidateItem("案/中/奥/d.md")).candidate_headings, ["空の見出し", "案", "案/中", "案/中/奥"]);
  const removed = withoutCandidateItem(board, "案/a.md");
  assert.deepEqual(removed.candidates.map((i) => i.path), ["直下.md", "案/b.md", "やめた.md"]);
  assert.deepEqual(removed.candidate_headings, board.candidate_headings);
  assert.equal(withoutCandidateItem(board, "ない.md"), board);
});

const movedBoard = makeTaskBoard({
  candidates: ["画面/a.md", "画面/奥/b.md", "画面案/c.md", "d.md"].map((p) => makeCandidateItem(p)),
  candidate_headings: ["画面", "画面/奥", "画面案"],
});

test("動いた候補・フォルダ: パス・名前・フォルダを付け替え、名前の頭が同じだけのフォルダは変えない。2 回当てても・関係なくても同じ値", () => {
  const renamed = withMovedCandidates(movedBoard, "画面", "見た目");
  assert.deepEqual(renamed.candidates.map((i) => [i.path, i.heading]), [["見た目/a.md", "見た目"], ["見た目/奥/b.md", "見た目/奥"], ["画面案/c.md", "画面案"], ["d.md", null]]);
  assert.deepEqual(renamed.candidate_headings, ["見た目", "見た目/奥", "画面案"]);
  assert.equal(withMovedCandidates(renamed, "画面", "見た目"), renamed);
  const file = withMovedCandidates(movedBoard, "d.md", "新/中/e.md");
  assert.deepEqual([file.candidates[3]?.name, file.candidates[3]?.heading], ["e", "新/中"]);
  assert.deepEqual(file.candidate_headings, ["画面", "画面/奥", "画面案", "新", "新/中"]);
  assert.equal(withMovedCandidates(movedBoard, "ない.md", "x.md"), movedBoard);
  assert.equal(withMovedCandidates(movedBoard, "", "x"), movedBoard);
});

test("作ったフォルダは途中のフォルダと一緒に足し、もうあれば同じ値", () => {
  const added = withCandidateFolder(movedBoard, "新/中");
  assert.deepEqual(added.candidate_headings, ["画面", "画面/奥", "画面案", "新", "新/中"]);
  assert.equal(withCandidateFolder(added, "新"), added);
});

test("動いた候補: 行き先がもう一覧にあれば、前のパスの行（同じ仮の名前であとから作ったもの）を動かさない", () => {
  const again = withCandidateItem(withMovedCandidates(movedBoard, "d.md", "e.md"), makeCandidateItem("d.md"));
  assert.equal(withMovedCandidates(again, "d.md", "e.md"), again);
});

test("動いた候補・フォルダ: タスク候補からなくなったもの（中のものも）と、.md でなくなったものは外す", () => {
  const gone = withMovedCandidates(movedBoard, "画面", null);
  assert.deepEqual([gone.candidates.map((i) => i.path), gone.candidate_headings], [["画面案/c.md", "d.md"], ["画面案"]]);
  assert.equal(withMovedCandidates(gone, "画面", null), gone);
  assert.deepEqual(withMovedCandidates(movedBoard, "d.md", "d.txt").candidates.map((i) => i.path), ["画面/a.md", "画面/奥/b.md", "画面案/c.md"]);
});
