// 中央のチャット・右の欄の子チャットの表示選択を覚え、ツールパネルの別ウィンドウへも届ける。
// メインのウィンドウ（mainChatSelectionHost）でルート・パネルの変化を 1 か所で監視し、別ウィンドウ（popoutChatSelectionHost）は知らせを受ける
import { useEffect, useEffectEvent } from "react";
import { createCell, useCell } from "@/foundation/ui/store";
import { reopened, useRoute } from "@/foundation/ui/navigation/router";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { allPanels, focusedTabOf, parsePanelKey, peekPanel, subscribePanels, type PanelState } from "@/features/panel/ui";
import { CHAT_SIDE_SURFACE, chatSidePanel } from "@/features/chat/ui/places";
import { isScreenShown } from "@/features/chat/ui/screen/chatScreens";
import { createChatSelectionTracker, type ChatDisplaySelection, type ChatRef, type PendingSideChild, type SelectionChange } from "./chatSelectionModel";

export type { ChatDisplaySelection };

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウで表示選択したチャット（ツールパネルの別ウィンドウが追従に使う。null = チャット以外へ移った・子チャットを閉じた） */
    chatSelection: ChatDisplaySelection | null;
  }
}

const selectionCell = createCell<ChatDisplaySelection | null>(null);
const tracker = createChatSelectionTracker();
/** 別ウィンドウ側で受け取るたびに振る通し番号（メインの再読み込みで番号が巻き戻っても新しい選択として扱えるように） */
let popoutSeq = 0;
/** 次の番号（hook の中でモジュールの変数を直に書き換えない。React Compiler 対策） */
const nextPopoutSeq = () => ++popoutSeq;

/** 欄の状態から、いま表示中の子チャットタブを取り出す（欄が閉じている・子チャット以外のタブなら null） */
export function activeSideChildOf(state: PanelState | undefined): ChatRef | null {
  if (!state?.open) return null;
  const tab = focusedTabOf(state);
  return tab?.kind === "child" ? { chatId: tab.childId, projectId: tab.projectId } : null;
}

/** すべての右の欄（agents:<親の ID>）から、いま表示中の子チャットの一覧を集める */
function collectSideChildren(): Map<number, ChatRef | null> {
  const map = new Map<number, ChatRef | null>();
  for (const [key, state] of allPanels()) {
    const parsed = parsePanelKey(key);
    if (parsed?.surface === CHAT_SIDE_SURFACE && typeof parsed.scope === "number") {
      map.set(parsed.scope, activeSideChildOf(state));
    }
  }
  return map;
}

/** メインのウィンドウで決まった選択の変化を店に入れ、別ウィンドウにも知らせる */
function applyMainChange(change: SelectionChange): void {
  if (!change.changed) return;
  const next = change.selection;
  selectionCell.set(next);
  // App の usePopoutHosts が同じコミットの useEffect で mainRoute を送ったあとに届くよう、別ウィンドウへの送信はマイクロタスクで送る
  queueMicrotask(() => postWindowMessage("chatSelection", next));
}

/** 親をこれから中央へ開いて子チャットを右の欄に出す操作の予約（openChildSide が呼ぶ） */
export function markPendingSideChild(pending: PendingSideChild): void {
  tracker.markPendingSideChild(pending);
}

/** 親がすでに表示中で、右の欄でもその子チャットがすでに表にあったときに改めて開く操作を受けた（openChildSide が呼ぶ） */
export function notifySideChildOpened(rootId: number, child: ChatRef): void {
  applyMainChange(tracker.onSideChildOpenedWhileShown(rootId, child));
}

/** いまの表示選択（部品から読む） */
export function useChatSelection(): ChatDisplaySelection | null {
  return useCell(selectionCell);
}

/** いまの表示選択（部品の外・確認の直前の確かめ用） */
export function currentChatSelection(): ChatDisplaySelection | null {
  return selectionCell.get();
}

/** メインのウィンドウ: 中央のチャット（route・reopened）と右の欄の子チャット（agents パネル）の表示選択を監視する */
export function useMainChatSelectionHost(): void {
  const route = useRoute();
  const mainChatId = route.name === "chat" ? route.chatId : null;
  const mainProjectId = route.name === "chat" ? route.projectId : null;
  const initTracker = useEffectEvent(() => tracker.init(mainChatId, collectSideChildren()));

  // 起動直後は初期値だけを覚えて、リロード時の自動切り替えを起こさない
  useEffect(() => {
    initTracker();
    const offReopen = reopened.subscribe((r) => {
      if (r.name === "chat") applyMainChange(tracker.onReopen({ chatId: r.chatId, projectId: r.projectId }));
    });
    return () => {
      offReopen();
    };
  }, []);

  useEffect(() => {
    const routeChat: ChatRef | null = mainChatId !== null && mainProjectId !== null ? { chatId: mainChatId, projectId: mainProjectId } : null;
    const sideChild = routeChat ? activeSideChildOf(peekPanel(chatSidePanel(routeChat.chatId))) : null;
    applyMainChange(tracker.onRoute(routeChat, sideChild));
  }, [mainChatId, mainProjectId]);

  useEffect(() => {
    const syncPanels = () => {
      const seen = new Set<number>();
      for (const [key, state] of allPanels()) {
        const parsed = parsePanelKey(key);
        if (parsed?.surface !== CHAT_SIDE_SURFACE || typeof parsed.scope !== "number") continue;
        const rootId = parsed.scope;
        seen.add(rootId);
        const visible = rootId === mainChatId || isScreenShown(rootId);
        applyMainChange(tracker.onSidePanelChange(rootId, activeSideChildOf(state), visible));
      }
      // プロジェクト削除などで消えた右の欄があれば null として片付ける
      if (mainChatId !== null && !seen.has(mainChatId)) {
        applyMainChange(tracker.onSidePanelChange(mainChatId, null, true));
      }
    };
    return subscribePanels(syncPanels);
  }, [mainChatId]);
}

/** 別ウィンドウ: メインのウィンドウから届く表示選択を受け取って店に入れる */
export function usePopoutChatSelectionHost(): void {
  useEffect(
    () =>
      onWindowMessage("chatSelection", (msg) => {
        selectionCell.set(msg ? { ...msg, seq: nextPopoutSeq() } : null);
      }),
    [],
  );
}
