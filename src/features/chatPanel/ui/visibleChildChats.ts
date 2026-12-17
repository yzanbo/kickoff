import { useSyncExternalStore } from "react";
import { useRoute } from "@/foundation/ui/navigation/router";
import { panelStateOf } from "@/features/panel/ui";
import { chatSidePanel } from "@/features/chat/ui";
import { receivedVisibleChildren, subscribeReceivedVisibleChildren } from "./childChatsRelay";
import { followedPanels, subscribeFollowedPanels, visibleChildIds } from "./panelFollow";

const NONE: ReadonlySet<number> = new Set();

/**
 * chatId のチャットの右の欄で見えている子チャットの ID。読む先は、サイドバーの別ウィンドウなら panelFollow の写し、
 * ツールパネルの別ウィンドウ・画面だけの別ウィンドウなら届いた並び（./childChatsRelay.ts）、ほかはこのウィンドウのパネル
 */
export function visibleChildIdsOf(chatId: number): readonly number[] {
  const followed = followedPanels();
  if (followed) return followed.children[chatId] ?? [];
  const received = receivedVisibleChildren();
  if (received) return received[chatId] ?? [];
  return visibleChildIds(panelStateOf(chatSidePanel(chatId)));
}

/** 読む先のどれかが変わったら listener を呼ぶ */
function subscribeVisibleChildSources(listener: () => void): () => void {
  const offFollowed = subscribeFollowedPanels(listener);
  const offReceived = subscribeReceivedVisibleChildren(listener);
  return () => {
    offFollowed();
    offReceived();
  };
}

/**
 * chatId のチャットの画面の右の欄で、見えている子チャットのタブ（null = チャットを開いていない。空）。
 * URL の RouteContext の外で読むとき（別ウィンドウの殻は、メインのウィンドウの URL を自分で受けて chatId を渡す）
 */
export function useVisibleChildChatsOf(chatId: number | null): ReadonlySet<number> {
  // チャットを開いていなければ読まない（ない欄の状態を作らない）。並びは文字にして比べ、変わったときだけ作り直す
  const ids = useSyncExternalStore(subscribeVisibleChildSources, () => (chatId === null ? "" : visibleChildIdsOf(chatId).join(",")));
  return ids === "" ? NONE : new Set(ids.split(",").map(Number));
}

/**
 * いま開いているチャットの画面の右の欄で、見えている子チャットのタブ（孫・ひ孫も同じ欄に並ぶ）。
 * サイドバーの子チャットの行・タスクの一覧の行を、開いているチャットと同じ灰色の見た目にするのに使う（右の欄を閉じていれば空。分けたペインなら、それぞれの表のタブ）。
 * 別ウィンドウでは、メインのウィンドウからの写し・届いた並びを読む（visibleChildIdsOf）
 */
export function useVisibleChildChats(): ReadonlySet<number> {
  const route = useRoute();
  return useVisibleChildChatsOf(route.name === "chat" ? route.chatId : null);
}
