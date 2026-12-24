import { readToggleOf, readToggleOfMany, type ReadToggle } from "@shared/chat/readTiming";
import { approvalIndex, chatStateOf } from "@shared/chat/stateCounts";
import type { Chat } from "@shared/chat/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { chatsApi } from "@/features/chat/ui/api/chats";
import { eachChat } from "@/features/chat/ui/chatActions";
import { readApprovals } from "@/features/chat/ui/store/approvals";
import { readHolds } from "./readHolds";

const READ_FAILED = "未読・既読を変えられませんでした";

/** 手で既読・未読を変えられなかったとき（右クリック・⌘⇧U・既読ボタンで同じ知らせ） */
export const reportReadFailure = reportFailure(READ_FAILED);

/**
 * 手で既読にする・未読にする（右クリック・⌘⇧U・既読ボタン）。未読にしたら覚え（見ている画面が既読に戻さない）、既読にしたら外す。
 * 既読は記録の ID を渡さず、そのまま消す（自分で選んだ操作なので、まだ一番下まで見ていなくても既読にする）
 */
export async function setChatRead(chat: Pick<Chat, "id" | "active_at">, toggle: ReadToggle): Promise<unknown> {
  if (toggle === "seen") {
    readHolds.release(chat.id);
    return chatsApi.markSeen(chat.id);
  }
  // 返事を待たずに覚える（未読の知らせより先に、押した直後の操作で既読に戻さない）
  readHolds.hold(chat);
  return chatsApi.markUnseen(chat.id).catch((e: unknown) => {
    readHolds.release(chat.id);
    throw e;
  });
}

/**
 * 何件かまとめて既読と未読を切り替える（サイドバーで選んだチャットの ⌘⇧U。向きは readToggleOfMany、作業中・回答待ちのチャットは変えない）。
 * 断られたものは最後にまとめて、名前と理由を知らせる（1 件だけなら理由だけ。eachChat）。
 * 状態は押したときの回答待ちの一覧で決める（部品の描き直しを増やさないよう、店を購読しない）
 */
export async function toggleChatsRead(chats: readonly Chat[]): Promise<void> {
  const pending = approvalIndex(readApprovals() ?? []);
  const states = chats.map((chat) => chatStateOf(chat, pending));
  const toggle = readToggleOfMany(states);
  if (toggle === null) return;
  const targets = chats.filter((_, i) => readToggleOf(states[i]) === toggle);
  await eachChat(targets.length === 1 ? targets[0] : targets, READ_FAILED, (chat) => setChatRead(chat, toggle)).catch(reportReadFailure);
}
