// 子チャットの回答待ちに答えに行く（親の流れのカード・入力欄の上の知らせの「答える」）
import type { Chat } from "@shared/chat/types";
import { popoutIsOpen } from "@/foundation/ui/navigation/openPopouts";
import { openChat, screenOfChat } from "@/features/chat/ui";

/** 右の欄に開いた子チャットの、回答待ちのカードを探す回数の上限（開いたばかりの画面が描かれるのを、描くたびに待つ） */
const FOCUS_TRIES = 60;

/**
 * 答える: 右の欄に子チャットを開き、ピントを回答待ちのカードへ移す（自分で押したので移してよい。答えるのは、前提の見える子チャットの中）。
 * 画面が描かれるまで待つので、カードは描くたびに探す（見つからなければ何もしない）
 */
export function answerChild(chat: Chat) {
  // 別ウィンドウで開いていれば、そのウィンドウを前に出す（同じ会話を右の欄にもう 1 つ開かない。ピントは、そのウィンドウの中までは移せない）
  if (popoutIsOpen({ kind: "chat", chatId: chat.id })) return void openChat(chat, "window");
  openChat(chat, "side");
  let tries = 0;
  const focus = () => {
    const card = screenOfChat(chat.id)?.root.current?.querySelector<HTMLElement>(".approval-card");
    // 選ぶ・書く所を先に（質問の選択肢・理由の欄）。なければ押せるボタン（承認の「許可」など。畳むボタンは除く）
    const target = card?.querySelector<HTMLElement>("input:not([type=file]), textarea") ?? card?.querySelector<HTMLElement>("button:not(.question-fold):not(:disabled)");
    if (target) {
      card?.scrollIntoView({ block: "nearest" });
      target.focus();
    } else if (++tries < FOCUS_TRIES) requestAnimationFrame(focus);
  };
  requestAnimationFrame(focus);
}
