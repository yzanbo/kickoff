import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import type { PanelTab } from "@/features/panel/ui";
import type { ChatTask } from "@shared/chat/chatTask";
import { clusterGroupOf, clusterTabDrop } from "./clusterTabDrop";
import { OTHER_CLUSTER } from "./tabClusters";
import type { BucketHead } from "@/features/chatList/ui";

const g5: BucketHead = { key: "p1/g5", kind: "group", label: "実装", projectId: 1, group: makeGroup(5, { name: "実装" }) };
const none: BucketHead = { key: "p1/ungrouped", kind: "ungrouped", label: "No Chat Group", projectId: 1 };
const chatTab = (id: number): PanelTab => ({ key: `chat:${id}`, kind: "chat", id, projectId: 1 });

test("clusterGroupOf: 自分で作ったグループはその ID、グループなしは null、ほかのまとまりは undefined", () => {
  assert.equal(clusterGroupOf(g5), 5);
  assert.equal(clusterGroupOf(none), null);
  assert.equal(clusterGroupOf({ key: "p1/archived", kind: "archived", label: "アーカイブ済み", projectId: 1 }), undefined);
  assert.equal(clusterGroupOf(OTHER_CLUSTER), undefined);
});

test("clusterTabDrop: チャットのタブはそのグループ・グループなしへ移す。同じグループ・子チャット・ほかのプロジェクトは移さない", () => {
  assert.deepEqual(clusterTabDrop(none, chatTab(3), makeChat(3, { group_id: 5 })), { kind: "chat", chatId: 3, groupId: null });
  assert.deepEqual(clusterTabDrop(g5, chatTab(3), makeChat(3, { group_id: null })), { kind: "chat", chatId: 3, groupId: 5 });
  assert.equal(clusterTabDrop(g5, chatTab(3), makeChat(3, { group_id: 5 })), null);
  assert.equal(clusterTabDrop(none, chatTab(3), makeChat(3, { group_id: null })), null);
  assert.equal(clusterTabDrop(none, chatTab(3), makeChat(3, { group_id: 5, parent_chat_id: 1 })), null);
  assert.equal(clusterTabDrop(none, chatTab(3), makeChat(3, { group_id: 5, project_id: 2 })), null);
  assert.equal(clusterTabDrop(none, chatTab(3), undefined), null);
  assert.equal(clusterTabDrop(OTHER_CLUSTER, chatTab(3), makeChat(3, { group_id: 5 })), null);
});

test("clusterTabDrop: 送る前の新しいチャットは作成先のグループを変える（同じ作成先・ほかのプロジェクトは変えない）。チャット以外のタブは移さない", () => {
  const tab: PanelTab = { key: "new:1", kind: "new" };
  const draft = (group?: number, projectId = 1) => ({ projectId, group });
  assert.deepEqual(clusterTabDrop(none, tab, undefined, draft(5)), { kind: "draft", tabKey: "new:1", groupId: null, groupName: undefined });
  assert.deepEqual(clusterTabDrop(g5, tab, undefined, draft()), { kind: "draft", tabKey: "new:1", groupId: 5, groupName: "実装" });
  assert.equal(clusterTabDrop(none, tab, undefined, draft()), null);
  assert.equal(clusterTabDrop(g5, tab, undefined, draft(undefined, 2)), null);
  // 下書きが見つからないタブは移さない
  assert.equal(clusterTabDrop(g5, tab, undefined), null);
  assert.equal(clusterTabDrop(none, { key: "browser:1", kind: "browser", url: "about:blank", title: "ブラウザ" }, undefined), null);
});

const task63 = { number: 63, name: "タスク", state: "implementing" as const, state_changed_at: "2026-12-01T00:00:00Z" };
const t63: BucketHead = { key: "p1/t:63", kind: "task", label: "0063 タスク", projectId: 1, task: task63 };
const untasked: BucketHead = { key: "p1/t:none", kind: "untasked", label: "タスクなし", projectId: 1 };
const linked = (number: number, link: ChatTask["link"] = "direct") => ({ ...task63, number, link });

test("clusterTabDrop: チャットのタブをタスクに落とすとつなぎ（つなぎ替えも）、タスクなしなら外す。変わらない・ファイルのチャット・子チャット・下書きは何もしない", () => {
  const free = makeChat(3);
  assert.deepEqual(clusterTabDrop(t63, chatTab(3), free), { kind: "task", target: { projectId: 1, task: task63 }, plan: { link: [free], relink: 0, unlink: [] } });
  const other = makeChat(3, { task: linked(70) });
  assert.deepEqual(clusterTabDrop(t63, chatTab(3), other), { kind: "task", target: { projectId: 1, task: task63 }, plan: { link: [other], relink: 1, unlink: [] } });
  const inside = makeChat(3, { task: linked(63) });
  assert.equal(clusterTabDrop(t63, chatTab(3), inside), null);
  assert.deepEqual(clusterTabDrop(untasked, chatTab(3), inside), { kind: "task", target: { projectId: 1, task: null }, plan: { link: [], relink: 0, unlink: [inside] } });
  assert.equal(clusterTabDrop(untasked, chatTab(3), free), null);
  assert.equal(clusterTabDrop(untasked, chatTab(3), makeChat(3, { task: linked(63, "file") })), null);
  // 子チャットは親と同じタスクになるので、子チャットのタブだけではつなぐ・外すをしない
  assert.equal(clusterTabDrop(t63, chatTab(3), makeChat(3, { parent_chat_id: 1, task: linked(70, "inherited") })), null);
  assert.equal(clusterTabDrop(untasked, chatTab(3), makeChat(3, { parent_chat_id: 1, task: linked(63, "inherited") })), null);
  assert.equal(clusterTabDrop(t63, chatTab(3), makeChat(3, { project_id: 2 })), null);
  assert.equal(clusterTabDrop(t63, { key: "new:1", kind: "new" }, undefined, { projectId: 1 }), null);
});
