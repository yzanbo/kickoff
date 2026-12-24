import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { agentTabKey, chatTab, childTab, subagentTab } from "@/features/panel/ui";
import { chatTabLabel, chatTabName, chatTabWorkplace, childTabLabel, reopenChatTab, subagentTabRules, tabTaskMarks } from "./chatTabModel";

test("名前: チャットは知っているチャットの最新の名前 → タブが覚えた名前 → 「チャット」", () => {
  const t = chatTab({ id: 1, project_id: 1, title: "前の名前" });
  assert.equal(chatTabLabel(t, makeChat(1, { title: "新しい名前" })), "新しい名前");
  assert.equal(chatTabLabel(t, undefined), "前の名前");
  const blank = chatTab({ id: 2, project_id: 1 });
  assert.equal(chatTabLabel(blank, undefined), "チャット");
});

test("名前: タスクにつながるチャット・子チャットは、文の所の名前に番号と状態を添える（覚えた名前だけのときは名前だけ）", () => {
  const task = makeChatTask(63);
  assert.equal(chatTabLabel(chatTab({ id: 1, project_id: 1, title: "前の名前" }), makeChat(1, { title: "移行", task })), "0063 移行 ［仕様作成］");
  const child = childTab({ chatId: 1, childId: 2, projectId: 1, title: "開いたときの名前" });
  assert.equal(childTabLabel(child, makeChat(2, { title: "調べる", task })), "0063 調べる ［仕様作成］");
  assert.equal(childTabLabel(child, undefined), "開いたときの名前");
});

test("名前そのもの: 番号と状態を添えず、知っているチャットのいまの名前 → タブが覚えた名前 → 空（名前のないチャットも空のまま）", () => {
  const t = chatTab({ id: 1, project_id: 1, title: "前の名前" });
  assert.equal(chatTabName(t, makeChat(1, { title: "移行", task: makeChatTask(63) })), "移行");
  assert.equal(chatTabName(t, makeChat(1, { title: "" })), "");
  assert.equal(chatTabName(t, undefined), "前の名前");
  assert.equal(chatTabName(chatTab({ id: 2, project_id: 1 }), undefined), "");
});

test("タスクの印: 測り直すキーは、状態が変わったとき・砂時計が付いた外れたときに変わる", () => {
  const wait = { number: 126, name: "a", state: "implementing" as const, reason: null };
  const plain = tabTaskMarks(makeChatTask(145));
  const waiting = tabTaskMarks({ ...makeChatTask(145), waits: [wait] });
  assert.deepEqual([plain.waiting, waiting.waiting], ["", "0126 の完了待ち"]);
  assert.equal(new Set([plain.key, waiting.key, tabTaskMarks({ ...makeChatTask(145), state: "implementing" }).key]).size, 3);
  assert.equal(tabTaskMarks({ ...makeChatTask(145), waits: [{ ...wait, state: "done" }] }).key, plain.key);
});

test("サブエージェントのタブ: 同じサブエージェントは 1 つのタブ、名前は開いたときの名前、そのチャットを消したら閉じる", () => {
  const tab = subagentTab({ chatId: 33, agentKey: "toolu_1", title: "調査" });
  assert.equal(tab.key, agentTabKey("toolu_1"));
  assert.equal(subagentTab({ chatId: 33, agentKey: "toolu_1", title: "名前が変わった" }).key, tab.key);
  assert.equal(subagentTabRules.label(tab), "調査");
  assert.equal(subagentTabRules.ownerChatId?.(tab), 33);
  assert.equal(subagentTabRules.projectOf(tab), undefined);
});

test("サブエージェントのタブ: 入れ子のものは名前の前に「↳」、乗せると外側からの道筋。入れ子でなければ名前だけ", () => {
  const nested = subagentTab({ chatId: 33, agentKey: "toolu_2", title: "洗い出し", path: "調査 › 洗い出し" });
  assert.equal(subagentTabRules.label(nested), "↳ 洗い出し");
  assert.equal(subagentTabRules.hint?.(nested), "調査 › 洗い出し");
  const top = subagentTab({ chatId: 33, agentKey: "toolu_1", title: "調査" });
  assert.equal("path" in top, false);
  assert.equal(subagentTabRules.hint?.(top), "調査");
});

test("開き直し: 検索結果から（focus 付きで）開き直したら強調する発言だけ変え、focus がなければそのまま表示する", () => {
  assert.deepEqual(reopenChatTab(chatTab({ id: 1, project_id: 1 }, 42)), { kind: "chat", fields: { focus: 42 } });
  assert.equal(reopenChatTab(chatTab({ id: 1, project_id: 1 })), undefined);
});

test("作業場所（タブの列からターミナルを開く場所）: チャットのワークツリー → 本体。チャットがまだ届いていなければタブのプロジェクトの本体", () => {
  const t = chatTab({ id: 5, project_id: 2 });
  assert.deepEqual(chatTabWorkplace(t, makeChat(5, { project_id: 2, worktree_path: "/repo/b-worktrees/feat" })), { projectId: 2, worktree: "/repo/b-worktrees/feat" });
  assert.deepEqual(chatTabWorkplace(t, undefined), { projectId: 2, worktree: null });
});
