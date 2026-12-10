import assert from "node:assert/strict";
import { test } from "vitest";
import { makeInboxItem, makePendingFolder, makeTaskBoard, makeTaskSummary } from "@shared/tasks/testing";
import { boardView, isEmptyView, withInboxItem, withoutInboxItem, withoutTask, withTask } from "./boardModel";

const board = makeTaskBoard({
  tasks: [
    makeTaskSummary(3, { state: "running" }),
    makeTaskSummary(1, { state: "considering" }),
    makeTaskSummary(2, { state: "considering" }),
    makeTaskSummary(4, { state: "done" }),
  ],
  inbox: [
    makeInboxItem("直下.md"),
    makeInboxItem("案/a.md"),
    makeInboxItem("案/b.md", { state: "done", state_changed_at: "2026-12-02T00:00:00Z" }),
    makeInboxItem("やめた.md", { state: "cancelled", cancel_reason: "要らない" }),
  ],
  inbox_headings: ["空の見出し", "案"],
});

test("一覧のまとめ方: 受け箱は直下・見出し（候補のない見出しも）・済んだ / やめた候補に分け、タスクは状態の順にまとめる", () => {
  const view = boardView(board, null);
  assert.deepEqual(view.inbox?.loose.map((i) => i.path), ["直下.md"]);
  assert.deepEqual(
    view.inbox?.headings.map((h) => [h.heading, h.items.map((i) => i.path)]),
    [
      ["空の見出し", []],
      ["案", ["案/a.md"]],
    ],
  );
  assert.deepEqual(view.inbox?.closed.map((i) => i.path), ["案/b.md", "やめた.md"]);
  // タスクのない状態（実行待ち・取消）は出さず、中の並びはコアの返した順のまま
  assert.deepEqual(
    view.groups.map((g) => [g.state, g.tasks.map((t) => t.number)]),
    [
      ["running", [3]],
      ["considering", [1, 2]],
      ["done", [4]],
    ],
  );
  assert.equal(isEmptyView(view), false);
});

test("一覧のまとめ方: 検索の間は当たったものだけ出し、当たりのない見出し・まとまりは出さない", () => {
  const view = boardView(board, { tasks: [2], inbox: ["案/b.md"] });
  assert.deepEqual(view.inbox?.loose, []);
  assert.deepEqual(view.inbox?.headings, []);
  assert.deepEqual(view.inbox?.closed.map((i) => i.path), ["案/b.md"]);
  assert.deepEqual(view.groups.map((g) => [g.state, g.tasks.map((t) => t.number)]), [["considering", [2]]]);
  const none = boardView(board, { tasks: [], inbox: [] });
  assert.equal(none.inbox, null);
  assert.equal(isEmptyView(none), true);
});

test("一覧のまとめ方: 候補も見出しもなければ受け箱を出さない", () => {
  const view = boardView(makeTaskBoard({ tasks: [makeTaskSummary(1)] }), null);
  assert.equal(view.inbox, null);
  assert.equal(isEmptyView(boardView(makeTaskBoard(), null)), true);
});

test("一覧のまとめ方: 取り込み待ちはいちばん上に全部出し、検索の間は番号・名前・フォルダの名前で絞る（コアの検索に入らないため）", () => {
  const withPending = makeTaskBoard({ pending: [makePendingFolder("0083_【仕様済】移したもの"), makePendingFolder("0005_控えあり")] });
  assert.deepEqual(boardView(withPending, null).pending.map((p) => p.number), [83, 5]);
  assert.equal(isEmptyView(boardView(withPending, null)), false);
  const none = { tasks: [], inbox: [] };
  assert.deepEqual(boardView(withPending, none, ["83"]).pending.map((p) => p.number), [83]);
  assert.deepEqual(boardView(withPending, none, ["仕様済"]).pending.map((p) => p.number), [83]);
  assert.deepEqual(boardView(withPending, none, ["控え"]).pending.map((p) => p.number), [5]);
  assert.equal(isEmptyView(boardView(withPending, none, ["ない"])), true);
});

test("一覧の値を直す: タスクは番号で置き換えて並べ直し、消したら外す", () => {
  const moved = withTask(board, makeTaskSummary(1, { state: "running" }));
  assert.deepEqual(moved.tasks.map((t) => t.number), [1, 3, 2, 4]);
  const added = withTask(board, makeTaskSummary(9));
  assert.deepEqual(added.tasks.map((t) => t.number), [3, 1, 2, 9, 4]);
  assert.deepEqual(withoutTask(board, 3).tasks.map((t) => t.number), [1, 2, 4]);
  // ないタスクを外しても同じ値のまま（店が描き直さない）
  assert.equal(withoutTask(board, 99), board);
});

test("一覧の値を直す: 候補はパスで置き換え、新しい候補は後ろへ足し、新しい見出しも足す", () => {
  const done = withInboxItem(board, makeInboxItem("直下.md", { state: "done" }));
  assert.equal(done.inbox[0]?.state, "done");
  assert.equal(done.inbox.length, board.inbox.length);
  const added = withInboxItem(board, makeInboxItem("新しい/c.md"));
  assert.equal(added.inbox.at(-1)?.path, "新しい/c.md");
  assert.deepEqual(added.inbox_headings, ["空の見出し", "案", "新しい"]);
  const removed = withoutInboxItem(board, "案/a.md");
  assert.deepEqual(removed.inbox.map((i) => i.path), ["直下.md", "案/b.md", "やめた.md"]);
  assert.deepEqual(removed.inbox_headings, board.inbox_headings);
  assert.equal(withoutInboxItem(board, "ない.md"), board);
});
