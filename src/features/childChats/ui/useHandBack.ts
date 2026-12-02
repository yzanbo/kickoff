// 「親チャットに渡す ▾」の状態と操作（描くのは HandBackButton）: 今回だけ選ぶ渡すもの・渡したあと、押したときに渡す・まとめを頼む
import { useState, type MouseEvent } from "react";
import { HANDOFF_VIA_LABELS, type HandoffVia } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { HandoffAfter } from "@shared/chat/handoff";
import { hasFreshReply, type ChildCard } from "@shared/childChats/cards";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting } from "@/foundation/ui/storage";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useActionButton, useKnownChat } from "@/features/chat/ui";
import { handOffTurn, requestHandoff } from "./handBack";
import { storage } from "./storage";

/** ボタンの名前（渡したあとに新しい答えがあれば「新しい答えを渡す」） */
export const HAND_BACK_LABEL = "親チャットに渡す";
const FRESH_LABEL = "新しい答えを渡す";

/** カード用の要約から、ボタンの名前を決める（渡したあとに、まだ渡していない新しい答えがあれば FRESH_LABEL） */
export const handBackLabelOf = (card: Pick<ChildCard, "reply" | "handed"> | null | undefined): string => (card && hasFreshReply(card) ? FRESH_LABEL : HAND_BACK_LABEL);

/** ▾ で選ぶ、今回だけの渡すもの（reply = 最後の答え / summary = まとめを書いてもらって渡す） */
export type HandBackWhat = "reply" | "summary";

/**
 * 子チャット chat の、作業の終わり turnEventId（null = 渡せる答えがまだない）を親チャットに渡すボタンの状態と操作。
 * 押すと設定の渡し方（handBackVia）と渡したあと（handBackAfter）で渡し、▾ を開くたびに、今回だけの渡すもの・渡したあとを設定の値から選び直す
 */
export function useHandBack(chat: Chat, turnEventId: number | null) {
  const menu = useContextMenu({ align: "start" });
  const [defaultVia] = useSetting(storage.settings.handBackVia);
  // ▾ のメニューで選んだ、今回だけの渡したあと（開くたびに設定の値から）
  const [after, setAfter] = useState<HandoffAfter>("keep");
  // ▾ のメニューで選んだ、今回だけの渡すもの（開くたびに「最後の答え」から。答えがまだなければ「まとめ」）
  const [what, setWhat] = useState<HandBackWhat>("reply");
  // 渡してから返るまで押せない（すばやく 2 回押しても 1 回だけ渡す）
  const action = useActionButton();
  const parent = useKnownChat(chat.parent_chat_id ?? 0);
  const none = turnEventId === null;
  const busy = chat.status === "running";
  const summary = what === "summary";
  // 今すぐ送るは、親が作業中なら、止めずにいまの作業に伝える
  const viaLabel = (via: HandoffVia) => (via === "send" && parent?.status === "running" ? "作業中の親に伝える" : HANDOFF_VIA_LABELS[via]);
  const run = (via: HandoffVia, afterThis: HandoffAfter) => {
    if (turnEventId !== null) action.press("", () => handOffTurn(chat, turnEventId, via, afterThis), "親チャットに渡せませんでした");
  };
  return {
    menu,
    what,
    setWhat,
    after,
    setAfter,
    none,
    busy,
    summary,
    /** メニューで選ばれて見える渡したあと（まとめは、書けてから自動で渡すので、そのまま残す） */
    shownAfter: summary ? "keep" : after,
    pending: action.pending(),
    viaLabel,
    tip: none ? "渡せる答えがまだありません（▾ から、まとめを書いてもらえます）" : `この答えをそのまま親チャットに渡す（${viaLabel(defaultVia)}。▾ で今回だけ別の渡し方）`,
    /** 主ボタン: 設定の渡し方と渡したあとで渡す */
    pressMain: () => run(defaultVia, readSetting(storage.settings.handBackAfter)),
    /** メニューの渡し方: まとめなら頼み、最後の答えなら今回の渡したあとで渡す */
    pick: (via: HandoffVia) => (summary ? void requestHandoff(chat, via) : run(via, after)),
    /** ▾: 開くときは、今回だけの選択を設定の値から選び直す */
    toggleMenu: (e: MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      if (!menu.isOpen) {
        setAfter(readSetting(storage.settings.handBackAfter));
        setWhat(none && !busy ? "summary" : "reply");
      }
      menu.toggle(e);
    },
  };
}
