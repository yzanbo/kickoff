// プロジェクトのアーカイブしていないチャットを、子チャット（孫も）とノートのチャットも入れて（つながりで数えるもの。タスクの一覧の行の点など）。
// ふつうの一覧（useChats）は子チャットとノートのチャットを入れず、useChatsWithChildren はノートのチャットを入れないので、ここで別に選ぶ
import { useSyncExternalStore } from "react";
import type { Chat } from "@shared/chat/types";
import { onServerEvent } from "@/foundation/ui/api/events";
import { createKeyedSelector } from "@/foundation/ui/store";
import { useStoreStatus } from "@/foundation/ui/store/useStore";
import { activeChats, NO_CHATS, sameItems } from "./knownChats";

// プロジェクトごとの直前の結果（中身が同じなら同じ配列を返し、読む部品を描き直さない）
const views = createKeyedSelector((projectId: number, active: Chat[] | undefined, prev: Chat[] | undefined) => {
  const next = (active ?? []).filter((c) => c.project_id === projectId);
  if (prev && sameItems(prev, next)) return prev;
  return next.length > 0 ? next : NO_CHATS;
});

// 消したプロジェクトの見え方は捨てる（覚え続けない）
onServerEvent("project_deleted", (e) => views.forget(e.id));

/** プロジェクトのアーカイブしていないチャットのすべて（子チャット・ノートのチャットも。最後に動いた順。一覧が届くまでは空） */
export function useProjectChatsWithNoteChats(projectId: number): Chat[] {
  useStoreStatus(activeChats);
  return useSyncExternalStore(activeChats.subscribe, () => views.get(projectId, activeChats.get().data));
}
