import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskPhase } from "@shared/chat/chatTask";
import { makeCandidateItem, makeTaskBoard, makeTaskSummary } from "@shared/tasks/testing";
import { focusKeyAfter, focusMoveOf, headerTasksView, rowOpenPlan } from "./headerTasksModel";

/** 店の一覧と同じ、compareTasks の順 */
const board = makeTaskBoard({
  tasks: [
    makeTaskSummary(2, { state: "implementing" }),
    makeTaskSummary(1, { state: "spec_writing" }),
    makeTaskSummary(3, { state: "spec_writing" }),
    makeTaskSummary(9, { state: "done" }),
    makeTaskSummary(8, { state: "done" }),
    makeTaskSummary(7, { state: "cancelled" }),
  ],
});
const CLOSED: ReadonlySet<TaskPhase> = new Set();
const loaded = { data: board, error: undefined, loading: false };

test("中身と失敗の知らせは別々に決まる（読めた一覧は、取り直しに失敗しても残す）", () => {
  const empty = makeTaskBoard({ tasks: [], candidates: [makeCandidateItem("a.md")] });
  const kinds = [undefined, empty, board].map((data) =>
    [undefined, "読めません"].map((error) => {
      const view = headerTasksView({ data, error, loading: false }, CLOSED);
      return [view.body.kind, view.notice?.message ?? null];
    }),
  );
  assert.deepEqual(kinds, [
    [["loading", null], ["none", "読めません"]],
    [["empty", null], ["empty", "読めません"]],
    [["list", null], ["list", "読めません"]],
  ]);
});

test("取り直している間も失敗の知らせを残し、取り直していると分かる", () => {
  assert.deepEqual(headerTasksView({ data: undefined, error: "読めません", loading: true }, CLOSED).notice, { message: "読めません", retrying: true });
  assert.equal(headerTasksView({ data: board, error: undefined, loading: true }, CLOSED).notice, null);
});

test("まとまりは流れの順で、空の大グループは出さず、完了・取消は畳んで件数だけを出す", () => {
  const { body } = headerTasksView(loaded, CLOSED);
  assert.equal(body.kind, "list");
  if (body.kind !== "list") return;
  assert.deepEqual(
    body.groups.map((g) => [g.phase, g.count, g.foldable, g.open, g.tasks.map((t) => t.number)]),
    [
      ["spec", 2, false, true, [1, 3]],
      ["impl", 1, false, true, [2]],
      ["done", 2, true, false, []],
      ["cancelled", 1, true, false, []],
    ],
  );
});

test("↑↓ でたどる順は描く順と同じ（行と、畳める見出し。開いた見出しの行も）", () => {
  assert.deepEqual(headerTasksView(loaded, CLOSED).navKeys, ["task:1", "task:3", "task:2", "phase:done", "phase:cancelled"]);
  assert.deepEqual(headerTasksView(loaded, new Set<TaskPhase>(["done"])).navKeys, ["task:1", "task:3", "task:2", "phase:done", "task:9", "task:8", "phase:cancelled"]);
});

test("ピントを置くのは、開いたとき・初めて項目が届いて置き場にあるとき・失われたときだけ", () => {
  const spots = ["holder", "lost", "elsewhere"] as const;
  const moves = (now: { opened: boolean; arrived: boolean; hasItems: boolean }) => spots.map((spot) => focusMoveOf({ ...now, spot }));
  assert.deepEqual(moves({ opened: false, arrived: false, hasItems: false }), ["first", "first", "first"]);
  assert.deepEqual(moves({ opened: true, arrived: false, hasItems: false }), [null, "restore", null]);
  assert.deepEqual(moves({ opened: true, arrived: false, hasItems: true }), ["first", "restore", null]);
  assert.deepEqual(moves({ opened: true, arrived: true, hasItems: true }), [null, "restore", null]);
});

test("行を押したあと: 入力欄へ移るのはパネルと右の欄に開いたときだけ、最大表示を解くのはいまのウィンドウに開くときだけ", () => {
  assert.deepEqual(rowOpenPlan("tab"), { focus: "composer", unmaximize: true });
  assert.deepEqual(rowOpenPlan("side"), { focus: "composer", unmaximize: true });
  assert.deepEqual(rowOpenPlan("inline"), { focus: "task", unmaximize: true });
  assert.deepEqual(rowOpenPlan("window"), { focus: "task", unmaximize: false });
  assert.deepEqual(rowOpenPlan(null), { focus: "task", unmaximize: false });
});

test("ピントの行き先: 残っていれば（別のまとまりへ移っても）同じ項目", () => {
  assert.equal(focusKeyAfter(["a", "b", "c"], ["b", "c", "a"], "a"), "a");
});

test("ピントの行き先: 消えたら後ろの近い項目、後ろになければ前の近い項目", () => {
  const prev = ["a", "b", "c", "d"];
  assert.equal(focusKeyAfter(prev, ["a", "c", "d"], "b"), "c");
  assert.equal(focusKeyAfter(prev, ["a", "d"], "b"), "d");
  assert.equal(focusKeyAfter(prev, ["a", "b", "c"], "d"), "c");
  // 前から近い順に探す
  assert.equal(focusKeyAfter(prev, ["a", "b"], "d"), "b");
});

test("ピントの行き先: 直前の項目が分からなければ先頭、項目がなければなし", () => {
  assert.equal(focusKeyAfter([], ["x", "y"], null), "x");
  assert.equal(focusKeyAfter(["a"], ["x", "y"], "知らない"), "x");
  assert.equal(focusKeyAfter(["a"], ["x", "y"], "a"), "x");
  assert.equal(focusKeyAfter(["a"], [], "a"), null);
});
