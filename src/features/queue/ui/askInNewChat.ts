// 送信待ちの指示を、新しいチャットで聞く（右クリックのメニュー。文と添付（画像も）を新しいチャットのタブの入力欄に入れて開く）
import type { QueuedMessage } from "@shared/chat/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { askInNewChatOf, useChatScreen, type NewChatSeed } from "@/features/chat/ui";
import type { QueueController } from "./queueController";

export type { NewChatSeed };

/** 選んだ指示（列の順に、文は空行を挟んでつなぎ、添付は順に並べる）を 1 つの初めの入力にする */
export function seedOf(queue: QueuedMessage[], ids: string[]): NewChatSeed {
  const picked = queue.filter((m) => ids.includes(m.id));
  return {
    text: picked
      .map((m) => m.text.trim())
      .filter(Boolean)
      .join("\n\n"),
    attachments: picked.flatMap((m) => m.attachments),
  };
}

/** 新しいチャットを開いて、開けたときだけ（remove なら）送信待ちから外す。ダイアログ等でキャンセル（false）されたときは外さない */
export async function runAskInNewChat(
  askInNewChat: (seed: NewChatSeed) => boolean | Promise<boolean> | void,
  seed: NewChatSeed,
  remove: boolean,
  removeQueued: () => Promise<unknown>,
): Promise<boolean> {
  const opened = await askInNewChat(seed);
  if (opened === false) return false;
  if (remove) await removeQueued();
  return true;
}

/**
 * 送信待ちの指示を新しいチャットで聞く操作（チャットのタブが入っているパネルの外では undefined で、メニューに出さない）。
 * 作成先は元のチャットと同じプロジェクト・グループ（新しいチャットの見出しで選び直せる）。
 * remove: 送信待ちから外す（新しいチャットへ移す）/ 外さない（元のチャットでも、このあと送る）
 */
export function useAskInNewChat(queue: QueuedMessage[], c: QueueController) {
  const screen = useChatScreen();
  const askInNewChat = askInNewChatOf(screen);
  if (!askInNewChat) return undefined;
  return (ids: string[], remove: boolean) => {
    void runAskInNewChat(askInNewChat, seedOf(queue, ids), remove, () => c.run({ op: "remove", ids }, reportFailure("送信待ちから外せませんでした")));
  };
}
