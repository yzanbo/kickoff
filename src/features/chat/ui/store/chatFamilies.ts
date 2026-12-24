// アーカイブ・削除・ほかのプロジェクトへの移動の確かめに出すもの（子孫・固定・ノートのチャット）。コアはアーカイブ済みの子の下まで一緒に片付ける・移すので、先にアーカイブ済みの一覧も読む
import { useSyncExternalStore } from "react";
import { pinnedInFamilies } from "@shared/chat/family";
import type { Chat } from "@shared/chat/types";
import { isUnder } from "@shared/foundation/path";
import { useStoreStatus } from "@/foundation/ui/store/useStore";
import { activeChats, archivedChats, knownChat, knownDescendants, subscribeKnown } from "./knownChats";

/** アーカイブ済みの一覧が届くまで待つ（届いていればすぐ。読めなければ、分かっている分だけで数える） */
async function loadArchivedChats(): Promise<void> {
  archivedChats.ensure();
  const { loaded, loading } = archivedChats.get();
  if (!loading) {
    // 失敗したばかりで、自動の取り直しを待っている間は、待たずにもう 1 回読む
    if (!loaded) await archivedChats.reload().catch(() => undefined);
    return;
  }
  await new Promise<void>((resolve) => {
    const off = archivedChats.subscribe(() => {
      if (archivedChats.get().loading) return;
      off();
      resolve();
    });
  });
}

/**
 * アーカイブしていないチャットの一覧が届くまで待つ（届いていればすぐ。読めなければ、店が自動で取り直して届くまで待つ）。
 * 別ウィンドウから戻されたチャットのように、開くのに親をたどるもので、開いたばかりの画面でも引けるようにする
 */
export async function untilChatsLoaded(): Promise<void> {
  if (activeChats.get().loaded) return;
  // 使っている間だけ取り直されるので、待つ間は使っていることにする
  const release = activeChats.retain();
  await new Promise<void>((resolve) => {
    const off = activeChats.subscribe(() => {
      if (!activeChats.get().loaded) return;
      off();
      resolve();
    });
  });
  release();
}

/** 知っているチャットとその子孫のうち、固定しているものの数 */
const knownPinnedCount = (targets: readonly Pick<Chat, "id">[]): number =>
  pinnedInFamilies(targets.flatMap((t) => knownChat(t.id) ?? []), (id) => knownDescendants(id, { archived: true }));

/** チャットとその子孫のうち、固定しているものの数（アーカイブ・削除の確かめの文に使う） */
export async function pinnedCountOf(targets: readonly Pick<Chat, "id">[]): Promise<number> {
  await loadArchivedChats();
  return knownPinnedCount(targets);
}

/** pinnedCountOf を部品から（片付けのダイアログのように、開いている間に変わるもの） */
export function usePinnedCount(targets: readonly Pick<Chat, "id">[]): number {
  useStoreStatus(activeChats);
  useStoreStatus(archivedChats);
  return useSyncExternalStore(subscribeKnown, () => knownPinnedCount(targets));
}

/** 子孫（アーカイブ済みも。targets には、先祖と一緒にその子孫を入れない） */
export async function allDescendantsOf(targets: readonly Pick<Chat, "id">[]): Promise<Chat[]> {
  await loadArchivedChats();
  return targets.flatMap((t) => knownDescendants(t.id, { archived: true }));
}

/** 子孫の数（archived: アーカイブ済みも数える。省けば、これから一緒にアーカイブするものだけ） */
export async function descendantCountOf(id: number, { archived = false }: { archived?: boolean } = {}): Promise<number> {
  return (await allDescendantsOf([{ id }])).filter((c) => archived || c.archived_at === null).length;
}

/** そのプロジェクトの、固定しているチャットの数（子チャット・ノートのチャットも。プロジェクトの削除の確かめに使う） */
export const pinnedCountInProject = (projectId: number): number => (activeChats.get().data ?? []).filter((c) => c.project_id === projectId && c.pinned).length;

/** そのノート（フォルダなら中のノート）のチャット（アーカイブ済みも。ノートの削除の確かめに使う） */
export async function noteChatsOf(projectId: number, notePath: string): Promise<Chat[]> {
  await loadArchivedChats();
  return [...(activeChats.get().data ?? []), ...(archivedChats.get().data ?? [])].filter((c) => c.project_id === projectId && c.note_path !== null && isUnder(c.note_path, notePath));
}
