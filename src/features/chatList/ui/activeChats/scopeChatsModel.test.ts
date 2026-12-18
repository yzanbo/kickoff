import { test } from "vitest";
import assert from "node:assert/strict";
import { EMPTY_STATE_COUNTS } from "@shared/chat/stateCounts";
import { makeChat } from "@shared/chat/testing";
import { makeProject } from "@shared/projects/testing";
import { pressedTab, pressScopeGroup, scopeEmptyText, scopeSources, scopeSummary, showsScopeGroup, tabCount, tabStates, totalCount, urgentState, type ScopeChatsOpen } from "./scopeChatsModel";

const counts = { ...EMPTY_STATE_COUNTS, running: 2, unread: 3 };

test("pressScopeGroup: 閉じているときは、押した組の範囲とタブで開く", () => {
  assert.deepEqual(pressScopeGroup(null, "project", "unread"), { group: "project", scope: "project", tab: "unread" });
  assert.deepEqual(pressScopeGroup(null, "all", "any"), { group: "all", scope: "all", tab: "any" });
});

test("pressScopeGroup: 同じチップ（同じ組の名前）をもう一度押すと閉じ、同じ組のほかのチップはタブを替える", () => {
  const open: ScopeChatsOpen = { group: "project", scope: "project", tab: "unread" };
  assert.equal(pressScopeGroup(open, "project", "unread"), null);
  assert.deepEqual(pressScopeGroup(open, "project", "running"), { group: "project", scope: "project", tab: "running" });
  assert.deepEqual(pressScopeGroup(open, "project", "any"), { group: "project", scope: "project", tab: "any" });
  assert.equal(pressScopeGroup({ ...open, tab: "any" }, "project", "any"), null);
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
  assert.deepEqual([...tabStates("any")], ["running", "needs_input", "unread", "failed"]);
  assert.deepEqual([...tabStates("unread")], ["unread"]);
  assert.equal(tabCount(counts, "any"), 5);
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
  assert.equal(scopeEmptyText("all", "any"), "すべてのプロジェクトに作業中・回答待ち・未読・失敗のチャットはありません");
  assert.equal(scopeSummary("project", counts), "このプロジェクト（作業中 2・未読 3）");
  assert.equal(scopeSummary("all", EMPTY_STATE_COUNTS), "すべてのプロジェクト（なし）");
});

const alpha = makeProject(1, { name: "alpha" });
const beta = makeProject(2, { name: "beta" });
const hidden = makeProject(3, { name: "しまった" });
const chats = [makeChat(1, { project_id: 1 }), makeChat(2, { project_id: 2 }), makeChat(3, { project_id: 3 })];
const chatIdsOf = (source: { chats: readonly { id: number }[] } | null | undefined) => source?.chats.map((c) => c.id);

test("scopeSources: すべて = サイドバーに出ているプロジェクト。開いているプロジェクトが出ていなければ末尾に足す", () => {
  const r = scopeSources(chats, [alpha, beta], hidden);
  assert.deepEqual(r.all?.projects.map((p) => p.id), [1, 2, 3]);
  assert.deepEqual(chatIdsOf(r.all), [1, 2, 3]);
  assert.equal(r.all?.mark, null);
  // 出ているなら足さない（同じプロジェクトを 2 回並べない）
  assert.deepEqual(scopeSources(chats, [alpha, beta], beta).all?.projects.map((p) => p.id), [1, 2]);
});

test("scopeSources: このプロジェクト = 開いているプロジェクトのチャットだけ。全プロジェクトの画面（null）では範囲なし", () => {
  const r = scopeSources(chats, [alpha, beta], beta);
  assert.deepEqual(chatIdsOf(r.project), [2]);
  assert.deepEqual(r.project?.projects, [beta]);
  assert.equal(r.project?.mark, beta);
  const all = scopeSources(chats, [alpha, beta], null);
  assert.equal(all.project, null);
  assert.deepEqual(chatIdsOf(all.all), [1, 2]);
});

test("showsScopeGroup: 数のない組は出さない。ただし、その組から開いた一覧が開いている間は出す", () => {
  assert.equal(showsScopeGroup("project", counts, null), true);
  assert.equal(showsScopeGroup("project", EMPTY_STATE_COUNTS, null), false);
  assert.equal(showsScopeGroup("project", EMPTY_STATE_COUNTS, { group: "project", scope: "all", tab: "any" }), true);
  // ほかの組から開いている一覧では出さない
  assert.equal(showsScopeGroup("project", EMPTY_STATE_COUNTS, { group: "all", scope: "project", tab: "any" }), false);
});

test("pressedTab: その組から開いていて、範囲もその組のままのときだけ、そのタブを開いている見た目にする", () => {
  assert.equal(pressedTab({ group: "project", scope: "project", tab: "unread" }, "project"), "unread");
  // 一覧の中で範囲を替えたら、どのチップも開いている見た目にしない
  assert.equal(pressedTab({ group: "project", scope: "all", tab: "unread" }, "project"), null);
  assert.equal(pressedTab({ group: "project", scope: "project", tab: "unread" }, "all"), null);
  assert.equal(pressedTab(null, "project"), null);
});
