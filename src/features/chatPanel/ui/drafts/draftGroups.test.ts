import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { deferred, settle } from "@shared/foundation/testing/async";
import { makeGroup } from "@shared/groups/testing";
import type { ChatGroup } from "@shared/groups/types";
import { publishServerEvent, publishServerOpen } from "@/foundation/ui/api/events";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { createNewChatDraft, newChatDraft, patchNewChatDraft } from "@/features/composer/ui";
import { groupsApi } from "@/features/groups/ui";
import { watchDraftGroups } from "./draftGroups";

installMemoryStorage();

/** 見張りを始め、プロジェクトごとのグループの一覧の答えを偽物にする（一覧を読んだプロジェクトを順に返す） */
function watch(groupsOf: (projectId: number) => Promise<ChatGroup[]>): number[] {
  const read: number[] = [];
  vi.spyOn(groupsApi, "groups").mockImplementation((projectId) => {
    read.push(projectId);
    return groupsOf(projectId);
  });
  onTestFinished(watchDraftGroups());
  return read;
}

/** グループ（なければグループなし）を作成先にした下書き */
const draft = (key: string, projectId: number, group?: number) =>
  createNewChatDraft(key, { projectId, group }, undefined, { text: `${key} の文`, ...(group === undefined ? {} : { groupName: `G${group}` }) });

/** 下書きの作成先のグループと、タブに出すその名前 */
const groupOf = (key: string) => [newChatDraft(key)?.group, newChatDraft(key)?.groupName];
const NO_GROUP = [undefined, undefined];

test("グループを消した知らせ（ほかのウィンドウ・スマホで消したときも）: そのグループを作成先にした下書きだけを、グループなしに戻す", () => {
  const read = watch(async () => []);
  draft("a", 1, 5);
  draft("b", 1, 6);
  publishServerEvent({ type: "group_deleted", id: 5, project_id: 1 });
  assert.deepEqual(groupOf("a"), NO_GROUP);
  assert.equal(newChatDraft("a")?.text, "a の文");
  assert.deepEqual(groupOf("b"), [6, "G6"]);
  assert.deepEqual(read, []);
});

test("つながったとき: 知らせの届いていない間に消えたグループを外す（グループが 1 つもない一覧でも）。グループのある下書きのないプロジェクトの一覧は読まない", async () => {
  const read = watch(async (projectId) => (projectId === 1 ? [makeGroup(6)] : []));
  draft("a", 1, 5);
  draft("b", 1, 6);
  draft("c", 2, 7);
  draft("d", 3);
  publishServerOpen();
  // 一覧が届くまでは外さない
  assert.deepEqual(groupOf("a"), [5, "G5"]);
  await settle();
  assert.deepEqual(groupOf("a"), NO_GROUP);
  assert.deepEqual(groupOf("b"), [6, "G6"]);
  assert.deepEqual(groupOf("c"), NO_GROUP);
  assert.deepEqual(read, [1, 2]);
});

test("一覧を読めなければ外さず、次につながったときに確かめる（ほかのプロジェクトの下書きは外す）", async () => {
  let down = true;
  watch((projectId) => (projectId === 1 && down ? Promise.reject(new Error("切れました")) : Promise.resolve([])));
  draft("a", 1, 5);
  draft("b", 2, 6);
  publishServerOpen();
  await settle();
  assert.deepEqual(groupOf("a"), [5, "G5"]);
  assert.deepEqual(groupOf("b"), NO_GROUP);
  down = false;
  publishServerOpen();
  await settle();
  assert.deepEqual(groupOf("a"), NO_GROUP);
});

test("一覧を読んでいる間に、作ったばかりのグループへ移した下書きは、そのまま", async () => {
  const answer = deferred<ChatGroup[]>();
  watch(() => answer.promise);
  draft("a", 1, 5);
  draft("b", 1, 5);
  publishServerOpen();
  patchNewChatDraft("a", { group: 8, groupName: "G8" });
  answer.resolve([]);
  await settle();
  assert.deepEqual(groupOf("a"), [8, "G8"]);
  assert.deepEqual(groupOf("b"), NO_GROUP);
});
