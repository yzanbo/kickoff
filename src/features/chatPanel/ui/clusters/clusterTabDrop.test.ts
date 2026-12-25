import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { TEST_TIME } from "@shared/foundation/testing/data";
import { makeGroup } from "@shared/groups/testing";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import type { PanelTab } from "@/features/panel/ui";
import type { BucketHead } from "@/features/chatList/ui";
import { emptyRead } from "@/features/chat/ui/testing";
import { dropFixture } from "@/features/chatList/ui/testing";
import { clusterGroupOf, clusterTabDrop, runClusterTabDrop, untaskedSeeds } from "./clusterTabDrop";
import { OTHER_CLUSTER } from "./tabClusters";

const g5: BucketHead = { key: "p1/g5", kind: "group", label: "実装", projectId: 1, group: makeGroup(5, { name: "実装" }) };
const g6: BucketHead = { key: "p1/g6", kind: "group", label: "点検", projectId: 1, group: makeGroup(6, { name: "点検" }) };
const none: BucketHead = { key: "p1/ungrouped", kind: "ungrouped", label: "No Chat Group", projectId: 1 };
const archivedCluster: BucketHead = { key: "p1/archived", kind: "archived", label: "アーカイブ済み", projectId: 1 };

/** own のまとまりに入っている、チャットのタブ（チャットの分からないタブは chat を渡さない）を落とす */
const dropChat = (cluster: BucketHead, own: BucketHead, chat: Chat | undefined) =>
  clusterTabDrop(cluster, { tab: { key: "chat:3", kind: "chat", id: 3, projectId: 1 }, own, chat }, dropFixture.lookup);
/** own のまとまりに入っている、送る前の新しいチャットのタブを落とす */
const dropDraft = (cluster: BucketHead, own: BucketHead, draft?: { projectId: number; group?: number }) => clusterTabDrop(cluster, { tab: { key: "new:1", kind: "new" }, own, draft }, dropFixture.lookup);
/** まとまりのグループへ移す */
const toGroup = (cluster: BucketHead, plan: { move?: Chat[]; restore?: Chat[]; detach?: Chat[] }) => ({
  kind: "group",
  target: { projectId: 1, groupId: cluster.group?.id ?? null, groups: cluster.group ? [cluster.group] : [] },
  plan: { move: [], restore: [], detach: [], foreign: [], ...plan },
});

test("clusterGroupOf: 自分で作ったグループはその ID、グループなしは null、ほかのまとまりは undefined", () => {
  assert.equal(clusterGroupOf(g5), 5);
  assert.equal(clusterGroupOf(none), null);
  assert.equal(clusterGroupOf(archivedCluster), undefined);
  assert.equal(clusterGroupOf(OTHER_CLUSTER), undefined);
});

test("clusterTabDrop: チャットのタブはそのグループ・グループなしへ移す。もうそのグループのもの・ほかのプロジェクトのものは何もしない", () => {
  const grouped = makeChat(3, { group_id: 5 });
  assert.deepEqual(dropChat(none, g5, grouped), toGroup(none, { move: [grouped] }));
  const free = makeChat(3);
  assert.deepEqual(dropChat(g5, none, free), toGroup(g5, { move: [free] }));
  assert.equal(dropChat(g5, g5, grouped), null);
  assert.equal(dropChat(none, none, free), null);
  assert.equal(dropChat(none, { ...g5, key: "p2/g5", projectId: 2 }, makeChat(3, { group_id: 5, project_id: 2 })), null);
  assert.equal(dropChat(none, g5, undefined), null);
  assert.equal(dropChat(OTHER_CLUSTER, g5, grouped), null);
});

test("clusterTabDrop: アーカイブ済みのタブは、グループが同じでも、サイドバーと同じく戻して入れる", () => {
  const archived = makeChat(3, { group_id: 5, archived_at: TEST_TIME });
  assert.deepEqual(dropChat(g5, archivedCluster, archived), toGroup(g5, { restore: [archived] }));
  assert.deepEqual(dropChat(none, archivedCluster, archived), toGroup(none, { restore: [archived] }));
  assert.equal(dropChat(archivedCluster, archivedCluster, archived), null);
});

test("clusterTabDrop: 子チャットのタブは、サイドバーと同じく親から外して入れる。自分のまとまり（No Chat Group）の中へ落としただけなら外さない", () => {
  const child = makeChat(3, { parent_chat_id: 1 });
  assert.deepEqual(dropChat(g5, none, child), toGroup(g5, { detach: [child] }));
  assert.equal(dropChat(none, none, child), null);
  // 作業中の子チャットは親から外せない
  assert.equal(dropChat(g5, none, makeChat(3, { parent_chat_id: 1, status: "running" })), null);
});

test("clusterTabDrop: 送る前の新しいチャットは作成先のグループを変える（同じ作成先・ほかのプロジェクトは変えない）。チャット以外のタブは移さない", () => {
  assert.deepEqual(dropDraft(none, g5, { projectId: 1, group: 5 }), { kind: "draft", tabKey: "new:1", groupId: null, groupName: undefined });
  assert.deepEqual(dropDraft(g5, none, { projectId: 1 }), { kind: "draft", tabKey: "new:1", groupId: 5, groupName: "実装" });
  assert.equal(dropDraft(none, none, { projectId: 1 }), null);
  assert.equal(dropDraft(g5, { ...none, key: "p2/ungrouped", projectId: 2 }, { projectId: 2 }), null);
  // 下書きが見つからないタブは移さない
  assert.equal(dropDraft(g5, OTHER_CLUSTER), null);
  const web: PanelTab = { key: "browser:1", kind: "browser", url: "about:blank", title: "ブラウザ" };
  assert.equal(clusterTabDrop(none, { tab: web, own: OTHER_CLUSTER }, dropFixture.lookup), null);
});

const taskCluster = (number: number): BucketHead => ({ key: `p1/t:${number}`, kind: "task", label: `${number}`, projectId: 1, task: makeChatTask(number) });
const t63 = taskCluster(63);
const t70 = taskCluster(70);
const untasked: BucketHead = { key: "p1/t:none", kind: "untasked", label: "タスクなし", projectId: 1 };

test("clusterTabDrop: チャットのタブをタスクに落とすとつなぎ（つなぎ替えも）、タスクなしなら外す。変わらない・ファイルのチャット・子チャット・下書きは何もしない", () => {
  const toTask = (cluster: BucketHead, plan: { link?: Chat[]; relink?: number; unlink?: Chat[] }) => ({
    kind: "task",
    target: { projectId: 1, task: cluster.task ?? null },
    plan: { link: [], relink: 0, unlink: [], ...plan },
  });
  const free = makeChat(3);
  assert.deepEqual(dropChat(t63, untasked, free), toTask(t63, { link: [free] }));
  const other = makeChat(3, { task: makeChatTask(70) });
  assert.deepEqual(dropChat(t63, t70, other), toTask(t63, { link: [other], relink: 1 }));
  const inside = makeChat(3, { task: makeChatTask(63) });
  assert.equal(dropChat(t63, t63, inside), null);
  assert.deepEqual(dropChat(untasked, t63, inside), toTask(untasked, { unlink: [inside] }));
  assert.equal(dropChat(untasked, untasked, free), null);
  assert.equal(dropChat(untasked, t63, makeChat(3, { task: makeChatTask(63, "file") })), null);
  // 子チャットは親と同じタスクになるので、子チャットのタブだけではつなぐ・外すをしない
  assert.equal(dropChat(t63, t70, makeChat(3, { parent_chat_id: 1, task: makeChatTask(70, "inherited") })), null);
  assert.equal(dropChat(untasked, t63, makeChat(3, { parent_chat_id: 1, task: makeChatTask(63, "inherited") })), null);
  assert.equal(dropChat(t63, untasked, makeChat(3, { project_id: 2 })), null);
  assert.equal(dropDraft(t63, untasked, { projectId: 1 }), null);
});

test("clusterTabDrop: アーカイブ済みのタブは、もうつながっているタスク（タスクなしも）へ落とすと、サイドバーと同じく戻すだけ。ほかのタスクへはつながない", () => {
  const archived = makeChat(3, { task: makeChatTask(63), archived_at: TEST_TIME });
  assert.deepEqual(dropChat(t63, archivedCluster, archived), { kind: "restore", chat: archived });
  assert.equal(dropChat(t70, archivedCluster, archived), null);
  const free = makeChat(3, { archived_at: TEST_TIME });
  assert.deepEqual(dropChat(untasked, archivedCluster, free), { kind: "restore", chat: free });
  // ほかのプロジェクトのタスク
  assert.equal(dropChat(t63, archivedCluster, makeChat(3, { project_id: 2, archived_at: TEST_TIME })), null);
});

test("untaskedSeeds: タスクから外せる（アーカイブ済みなら戻せる）チャットのタブをドラッグしている間だけ、タスクなしのチップを出す", () => {
  const seeds = (chat: Chat | undefined) => untaskedSeeds(chat, { pending: new Set() }, dropFixture.lookup).map((h) => h.key);
  assert.deepEqual(seeds(makeChat(3, { task: makeChatTask(63) })), [untasked.key]);
  assert.deepEqual(seeds(makeChat(3, { archived_at: TEST_TIME })), [untasked.key]);
  // ドラッグしていない・チャットのほかのタブ、もうタスクなし、外せないもの（ファイルのチャット・子チャット）
  assert.deepEqual(seeds(undefined), []);
  assert.deepEqual(seeds(makeChat(3)), []);
  assert.deepEqual(seeds(makeChat(3, { task: makeChatTask(63, "file") })), []);
  assert.deepEqual(seeds(makeChat(3, { parent_chat_id: 1, task: makeChatTask(63, "inherited") })), []);
});

/** コアに頼んだ変更（一覧の読み込みには空で答える） */
function recordChanges(): string[] {
  const sent: string[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") return Promise.resolve(emptyRead(url));
    sent.push(`${init?.method} ${url} ${String(init?.body)}`);
    return Promise.resolve(Response.json(makeChat(3)));
  });
  return sent;
}

test("アーカイブ済みのタブをグループのまとまりへ落とすと、確かめてから、戻すのとグループを変えるのを 1 回で頼む（やめたら何もしない）", async () => {
  const sent = recordChanges();
  const drop = dropChat(g6, archivedCluster, makeChat(3, { group_id: 5, archived_at: TEST_TIME }));
  assert.ok(drop);
  const refused = answerConfirm(null);
  runClusterTabDrop(drop, "kanban:1");
  await vi.waitFor(() => assert.equal(refused.length, 1));
  const asked = answerConfirm(false);
  runClusterTabDrop(drop, "kanban:1");
  await vi.waitFor(() => assert.deepEqual(sent, ['PATCH /api/chats/3 {"archived":false,"group_id":6}']));
  assert.deepEqual(asked.map((a) => a.title), ["チャット「チャット3」をアーカイブから戻しますか？"]);
});

test("グループを移せなければ、サイドバーと同じ題で知らせる", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error: "断る" }, { status: 409 })));
  const asked = answerConfirm(null);
  const drop = dropChat(g5, none, makeChat(3));
  assert.ok(drop);
  runClusterTabDrop(drop, "kanban:1");
  await vi.waitFor(() => assert.deepEqual(asked.map((a) => [a.title, a.message]), [["グループを移せませんでした", "断る"]]));
});
