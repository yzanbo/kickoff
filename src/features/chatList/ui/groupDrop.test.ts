import { test, vi } from "vitest";
import assert from "node:assert/strict";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { readSetting } from "@/foundation/ui/storage";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { groupsSettings, UNGROUPED_SORT_ID, type RunGroupAction } from "@/features/groups/ui";
import type { DraggedDraft } from "./drag";
import type { GroupDropPlan } from "./dropPlan";
import type { GroupTargetPlan } from "./dropRuleModel";
import { groupDropRun, groupMoveRun } from "./groupDrop";

installMemoryStorage();

const GROUPS = [makeGroup(4), makeGroup(5)];
const chatsPlan = (patch: Partial<GroupDropPlan<Chat>>): GroupTargetPlan => ({ kind: "chats", plan: { move: [], restore: [], detach: [], foreign: [], ...patch } });
const dragged = (...chats: Chat[]) => ({ kind: "chats", chats, local: true }) as const;

const MOVE_FAILED = "グループを移せませんでした";
const REORDER_FAILED = "チャットのグループを並べ替えられませんでした";

/** 起きたことを順に残す: run に渡った題と、コアに頼んだ変更（通信だけを差し替える）。done で、run に渡った操作の終わりを待つ */
function record() {
  const log: string[] = [];
  const actions: Promise<unknown>[] = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    log.push(`${init.method} ${url} ${String(init.body)}`);
    return Promise.resolve(Response.json([]));
  });
  const run: RunGroupAction = (action, failed) => {
    log.push(failed);
    actions.push(action());
  };
  return { log, run, done: () => Promise.all(actions) };
}

test("groupDropRun: チャットは、運んだものから作った before のあとに、落としたグループへ移す（グループなしなら外す）", async () => {
  for (const groupId of [5, null]) {
    const { log, run, done } = record();
    const before = (chats: readonly Chat[]) => () => {
      log.push(`before: ${chats.map((c) => c.id).join()}`);
      return Promise.resolve(true);
    };
    const chat = makeChat(8, { group_id: 4 });
    groupDropRun(groupId, { projectId: 1, groups: GROUPS, run, before })(chatsPlan({ move: [chat] }), null, dragged(chat, makeChat(9)));
    await done();
    assert.deepEqual(log, [MOVE_FAILED, "before: 8,9", `PATCH /api/chats/8 {"group_id":${groupId}}`]);
  }
});

test("groupDropRun: before が false なら、グループを移さない", async () => {
  const { log, run, done } = record();
  groupDropRun(5, { projectId: 1, groups: GROUPS, run, before: () => () => Promise.resolve(false) })(chatsPlan({ move: [makeChat(8)] }), null, dragged(makeChat(8)));
  await done();
  assert.deepEqual(log, [MOVE_FAILED]);
});

test("groupDropRun: before を作れなければ（外側に落とせない）、何も始めない", () => {
  const { log, run } = record();
  groupDropRun(5, { projectId: 1, groups: GROUPS, run, before: () => null })(chatsPlan({ move: [makeChat(8)] }), null, dragged(makeChat(8)));
  assert.deepEqual(log, []);
});

test("groupDropRun: 確かめの文に、移す先のグループの名前と、除いたものの知らせを出す", async () => {
  const { run, done } = record();
  const asked = answerConfirm(null);
  const archived = makeChat(6, { archived_at: "2026-12-01T00:00:00Z" });
  groupDropRun(5, { projectId: 1, groups: GROUPS, run })(chatsPlan({ restore: [archived], move: [makeChat(8)] }), "作業中の 1 件は移しません", dragged(archived, makeChat(8)));
  await done();
  assert.equal(asked[0]?.title, "2 件のチャットを「G5」へ移しますか？");
  assert.match(String(asked[0]?.message), /作業中の 1 件は移しません。$/);
});

test("groupDropRun: 下書きは、落としたグループと一緒に onDraft へ渡し、チャットの操作は始めない", () => {
  const { log, run } = record();
  const draft: DraggedDraft = { panel: "kanban", key: "new-1", projectId: 1 };
  const given: unknown[] = [];
  const drop = groupDropRun(4, { projectId: 1, groups: GROUPS, run, onDraft: (...args) => given.push(args) });
  drop({ kind: "draft", draft }, null, { kind: "draft", draft, local: true });
  // 中身を読めなかった下書き（ほかのウィンドウから運んだもの）は渡さない
  drop({ kind: "draft", draft: undefined }, null, { kind: "draft", draft: undefined, local: false });
  assert.deepEqual(given, [[draft, 4]]);
  assert.deepEqual(log, []);
});

test("groupMoveRun: 運んだ見出しを、相手の側へ動かした並びと「No Chat Group」の位置を保存する", async () => {
  // 1・No・2・3 の 1 を 3 の後ろへ → No・2・3・1
  const { log, run, done } = record();
  groupMoveRun({ projectId: 1, groupIds: [1, 2, 3], ungroupedAt: 1, run })(1, 3, "after");
  await done();
  assert.deepEqual(log, [REORDER_FAILED, 'PUT /api/projects/1/groups/order {"ids":[2,3,1]}']);
  assert.deepEqual(readSetting(groupsSettings.ungroupedAt(1)), []);
});

test("groupMoveRun: 「No Chat Group」の見出しだけを動かしたら、位置だけを覚える", async () => {
  // No・1・2 の No を 1 の後ろへ → 1・No・2
  const { log, run, done } = record();
  groupMoveRun({ projectId: 2, groupIds: [1, 2], ungroupedAt: 0, run })(UNGROUPED_SORT_ID, 1, "after");
  await done();
  assert.deepEqual(log, [REORDER_FAILED]);
  assert.deepEqual(readSetting(groupsSettings.ungroupedAt(2)), [1]);
});

test("groupMoveRun: 並びが変わらない所と、並べ替えない所（ungroupedAt が null）では、何も始めない", () => {
  const { log, run } = record();
  groupMoveRun({ projectId: 1, groupIds: [1, 2], ungroupedAt: 0, run })(1, 2, "before");
  groupMoveRun({ projectId: 1, groupIds: [1, 2], ungroupedAt: null, run })(1, 2, "after");
  assert.deepEqual(log, []);
});
