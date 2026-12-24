// chatList の画面のテストの補助（ほかの機能のテストからだけ読む）: サイドバーの行の表のテストが、画面と同じまとまり分けと並べ直しを店なしで呼ぶ。
// 落とし先の判断の表のテスト（sidebar・board）が、受け手と同じ決め方を同じ決まったデータで呼ぶ
import type { Chat } from "@shared/chat/types";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { Dragged, ReceiverLookup } from "./dropTargetModel";

export { bucketChats, type BucketContext } from "./buckets";
export { draftTaskPhase } from "./bucketHeads";
export { arrangeBuckets, chatListOrder } from "./bucketOrderModel";
export { overHandling, resolveDrop, type Dragged, type DropTargetRef, type TargetVerdict } from "./dropTargetModel";

// 落とし先の判断の表のテストの決まったデータ（chatList・sidebar・board のテストで同じ）
// プロジェクト 1: 1（グループ 4）─ 2（子）─ 3（孫）、5（作業中）、6（アーカイブ済み・グループ 4）、8、9（タスク 3 につないだ）。プロジェクト 2: 20。
// プロジェクト 3 はアーカイブした（チャットを移せない先）
const chats: Chat[] = [
  makeChat(1, { group_id: 4 }),
  makeChat(2, { parent_chat_id: 1 }),
  makeChat(3, { parent_chat_id: 2 }),
  makeChat(5, { status: "running" }),
  makeChat(6, { archived_at: "2026-12-01T00:00:00Z", group_id: 4 }),
  makeChat(8),
  makeChat(9, { task: makeChatTask(3) }),
  makeChat(20, { project_id: 2 }),
];
const chatOf = (id: number) => chats.find((c) => c.id === id);
const pick = (...ids: number[]): Chat[] => ids.map((id) => chatOf(id)!);

const lookup: ReceiverLookup = {
  chatOf,
  parentOf: (id) => chatOf(id)?.parent_chat_id ?? null,
  busyReason: (c, action) => (c.status === "running" ? `作業中のチャットは${action}できません` : null),
  detachReason: (c) => (c.status === "running" ? "作業中の子チャットは親から外せません" : null),
  projectRefusal: (projectId) => (projectId === 3 ? "アーカイブしたプロジェクト「古い」へは、チャットを移せません" : null),
};

/** このウィンドウで運んだチャット */
const local = (...ids: number[]): Dragged => ({ kind: "chats", chats: pick(...ids), local: true });

/**
 * 運ぶものの組（判断の表の列）: same = 同じプロジェクト / mixed = 混ざる / other = ほかのプロジェクト / otherWindowOver・otherWindowDrop = ほかのウィンドウから
 * （dragover は中身が読めない・落としたら読める）/ busy = 作業中 / child = 親を選ばない子 / archived = アーカイブ済み / draft = 下書き /
 * otherWindowDraft = ほかのウィンドウからの下書き（dragover）/ empty = 空
 */
const variants = {
  same: local(1),
  mixed: local(1, 20),
  other: local(20),
  otherWindowOver: { kind: "chats", chats: [], local: false },
  otherWindowDrop: { kind: "chats", chats: pick(1), local: false },
  busy: local(5),
  child: local(2),
  archived: local(6),
  draft: { kind: "draft", draft: { panel: "p", key: "k", projectId: 1 }, local: true },
  otherWindowDraft: { kind: "draft", draft: undefined, local: false },
  empty: { kind: "chats", chats: [], local: true },
} satisfies Record<string, Dragged>;

export const dropFixture = { chats, chatOf, pick, lookup, local, variants, task: makeChatTask(3) };
