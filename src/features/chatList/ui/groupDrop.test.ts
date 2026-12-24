import { test, vi } from "vitest";
import assert from "node:assert/strict";
import type { Chat } from "@shared/chat/types";
import { settle } from "@shared/foundation/testing/async";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { readSetting } from "@/foundation/ui/storage";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { groupsSettings, UNGROUPED_SORT_ID } from "@/features/groups/ui";
import type { DraggedDraft } from "./drag";
import type { GroupDropPlan } from "./dropPlan";
import type { GroupTargetPlan } from "./dropRuleModel";
import { groupDropRun, groupMoveRun } from "./groupDrop";

installMemoryStorage();

const GROUPS = [makeGroup(4), makeGroup(5)];
const chatsPlan = (patch: Partial<GroupDropPlan<Chat>>): GroupTargetPlan => ({ kind: "chats", plan: { move: [], restore: [], detach: [], foreign: [], ...patch } });
const dragged = (...chats: Chat[]) => ({ kind: "chats", chats, local: true }) as const;

/** 起きたことを順に残す（before と、コアに頼んだ変更）。通信だけを差し替える。refuse ならどれも断る */
function record({ refuse = false } = {}): string[] {
  const log: string[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    log.push(`${init.method} ${url} ${String(init.body)}`);
    return Promise.resolve(refuse ? Response.json({ error: "断る" }, { status: 409 }) : Response.json([]));
  });
  return log;
}

test("groupDropRun: チャットは、運んだものから作った before のあとに、落としたグループへ移す（グループなしなら外す）", async () => {
  for (const groupId of [5, null]) {
    const log = record();
    const before = (chats: readonly Chat[]) => () => {
      log.push(`before: ${chats.map((c) => c.id).join()}`);
      return Promise.resolve(true);
    };
    const chat = makeChat(8, { group_id: 4 });
    groupDropRun(groupId, { projectId: 1, groups: GROUPS, before })(chatsPlan({ move: [chat] }), null, dragged(chat, makeChat(9)));
    await settle();
    assert.deepEqual(log, ["before: 8,9", `PATCH /api/chats/8 {"group_id":${groupId}}`]);
  }
});

test("groupDropRun: before が false なら、グループを移さない", async () => {
  const log = record();
  groupDropRun(5, { projectId: 1, groups: GROUPS, before: () => () => Promise.resolve(false) })(chatsPlan({ move: [makeChat(8)] }), null, dragged(makeChat(8)));
  await settle();
  assert.deepEqual(log, []);
});

test("groupDropRun: before を作れなければ（外側に落とせない）、何も始めない", async () => {
  const log = record();
  groupDropRun(5, { projectId: 1, groups: GROUPS, before: () => null })(chatsPlan({ move: [makeChat(8)] }), null, dragged(makeChat(8)));
  await settle();
  assert.deepEqual(log, []);
});

test("groupDropRun: 確かめの文に、移す先のグループの名前と、除いたものの知らせを出す", async () => {
  record();
  const asked = answerConfirm(null);
  const archived = makeChat(6, { archived_at: "2026-12-01T00:00:00Z" });
  groupDropRun(5, { projectId: 1, groups: GROUPS })(chatsPlan({ restore: [archived], move: [makeChat(8)] }), "作業中の 1 件は移しません", dragged(archived, makeChat(8)));
  await settle();
  assert.equal(asked[0]?.title, "2 件のチャットを「G5」へ移しますか？");
  assert.match(String(asked[0]?.message), /作業中の 1 件は移しません。$/);
});

test("groupDropRun: 下書きは、落としたグループと一緒に onDraft へ渡し、チャットの操作は始めない", async () => {
  const log = record();
  const draft: DraggedDraft = { panel: "kanban", key: "new-1", projectId: 1 };
  const given: unknown[] = [];
  const drop = groupDropRun(4, { projectId: 1, groups: GROUPS, onDraft: (...args) => given.push(args) });
  drop({ kind: "draft", draft }, null, { kind: "draft", draft, local: true });
  // 中身を読めなかった下書き（ほかのウィンドウから運んだもの）は渡さない
  drop({ kind: "draft", draft: undefined }, null, { kind: "draft", draft: undefined, local: false });
  await settle();
  assert.deepEqual(given, [[draft, 4]]);
  assert.deepEqual(log, []);
});

test("groupMoveRun: 運んだ見出しを、相手の側へ動かした並びと「No Chat Group」の位置を保存する", async () => {
  // 1・No・2・3 の 1 を 3 の後ろへ → No・2・3・1
  const log = record();
  groupMoveRun({ projectId: 1, groupIds: [1, 2, 3], ungroupedAt: 1 })(1, 3, "after");
  await settle();
  assert.deepEqual(log, ['PUT /api/projects/1/groups/order {"ids":[2,3,1]}']);
  assert.deepEqual(readSetting(groupsSettings.ungroupedAt(1)), []);
});

test("groupMoveRun: 「No Chat Group」の見出しだけを動かしたら、位置だけを覚える", async () => {
  // No・1・2 の No を 1 の後ろへ → 1・No・2
  const log = record();
  groupMoveRun({ projectId: 2, groupIds: [1, 2], ungroupedAt: 0 })(UNGROUPED_SORT_ID, 1, "after");
  await settle();
  assert.deepEqual(log, []);
  assert.deepEqual(readSetting(groupsSettings.ungroupedAt(2)), [1]);
});

test("groupMoveRun: 並びが変わらない所と、並べ替えない所（ungroupedAt が null）では、何も始めない", async () => {
  const log = record();
  groupMoveRun({ projectId: 3, groupIds: [1, 2], ungroupedAt: 0 })(1, 2, "before");
  groupMoveRun({ projectId: 3, groupIds: [1, 2], ungroupedAt: null })(1, 2, "after");
  await settle();
  assert.deepEqual(log, []);
  assert.equal(readSetting(groupsSettings.ungroupedAt(3)), null);
});

test("groupDropRun・groupMoveRun: コアに断られたら、それぞれの題でお知らせを出す", async () => {
  record({ refuse: true });
  const asked = answerConfirm(null);
  groupDropRun(5, { projectId: 1, groups: GROUPS })(chatsPlan({ move: [makeChat(8)] }), null, dragged(makeChat(8)));
  await settle();
  groupMoveRun({ projectId: 1, groupIds: [1, 2], ungroupedAt: 0 })(1, 2, "after");
  await settle();
  assert.deepEqual(
    asked.map((a) => [a.title, a.message]),
    [
      ["グループを移せませんでした", "断る"],
      ["チャットのグループを並べ替えられませんでした", "断る"],
    ],
  );
});
