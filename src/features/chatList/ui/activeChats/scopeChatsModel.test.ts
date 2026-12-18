import { test } from "vitest";
import assert from "node:assert/strict";
import { EMPTY_STATE_COUNTS } from "@shared/chat/stateCounts";
import { pressScopeGroup, scopeEmptyText, scopeSummary, tabCount, tabStates, totalCount, urgentState, type ScopeChatsOpen } from "./scopeChatsModel";

const counts = { ...EMPTY_STATE_COUNTS, running: 2, unread: 3 };

test("pressScopeGroup: 閉じているときは、押した組の範囲とタブで開く", () => {
  assert.deepEqual(pressScopeGroup(null, "project", "unread"), { group: "project", scope: "project", tab: "unread" });
  assert.deepEqual(pressScopeGroup(null, "all", "all"), { group: "all", scope: "all", tab: "all" });
});

test("pressScopeGroup: 同じチップ（同じ組の名前）をもう一度押すと閉じ、同じ組のほかのチップはタブを替える", () => {
  const open: ScopeChatsOpen = { group: "project", scope: "project", tab: "unread" };
  assert.equal(pressScopeGroup(open, "project", "unread"), null);
  assert.deepEqual(pressScopeGroup(open, "project", "running"), { group: "project", scope: "project", tab: "running" });
  assert.deepEqual(pressScopeGroup(open, "project", "all"), { group: "project", scope: "project", tab: "all" });
  assert.equal(pressScopeGroup({ ...open, tab: "all" }, "project", "all"), null);
});

test("pressScopeGroup: ほかの組を押すと、その組の範囲で開き直す", () => {
  const open: ScopeChatsOpen = { group: "project", scope: "project", tab: "unread" };
  assert.deepEqual(pressScopeGroup(open, "all", "unread"), { group: "all", scope: "all", tab: "unread" });
});

test("pressScopeGroup: 一覧の中で範囲を替えたあとに開いた組を押すと、範囲を組に戻す（同じタブでも閉じない）", () => {
  const switched: ScopeChatsOpen = { group: "project", scope: "all", tab: "unread" };
  assert.deepEqual(pressScopeGroup(switched, "project", "unread"), { group: "project", scope: "project", tab: "unread" });
  assert.deepEqual(pressScopeGroup(switched, "project", "failed"), { group: "project", scope: "project", tab: "failed" });
});

test("tabStates・tabCount: 全部は 4 つの状態とその合計、ほかはその状態だけ", () => {
  assert.deepEqual([...tabStates("all")], ["running", "needs_input", "unread", "failed"]);
  assert.deepEqual([...tabStates("unread")], ["unread"]);
  assert.equal(tabCount(counts, "all"), 5);
  assert.equal(tabCount(counts, "unread"), 3);
  assert.equal(tabCount(counts, "failed"), 0);
  assert.equal(totalCount(EMPTY_STATE_COUNTS), 0);
});

test("urgentState: 数のある状態のうち急ぐ順で最初（なければ null）", () => {
  assert.equal(urgentState(counts), "running");
  assert.equal(urgentState({ ...EMPTY_STATE_COUNTS, failed: 1, unread: 1 }), "unread");
  assert.equal(urgentState(EMPTY_STATE_COUNTS), null);
});

test("scopeEmptyText・scopeSummary: 範囲と状態の名前で文を作る", () => {
  assert.equal(scopeEmptyText("project", "unread"), "このプロジェクトに未読のチャットはありません");
  assert.equal(scopeEmptyText("all", "all"), "すべてのプロジェクトに作業中・回答待ち・未読・失敗のチャットはありません");
  assert.equal(scopeSummary("project", counts), "このプロジェクト（作業中 2・未読 3）");
  assert.equal(scopeSummary("all", EMPTY_STATE_COUNTS), "すべてのプロジェクト（なし）");
});
