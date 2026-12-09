// キーで動かすチャットの操作（宣言は keys.ts の chatCommands。どれも既定のキーはない）: 押したキーがどれか・チャットに操作する・名前をその場で変え始める所
import { formatTaskNumber } from "@shared/chat/chatTask";
import { CHAT_TITLE_MAX, type Chat } from "@shared/chat/types";
import { commandHandler, matchKeyOf } from "@/foundation/ui/commands";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { chatsApi } from "./api/chats";
import { confirmArchiveChats } from "./chatActions";
import { CHAT_COMMAND_ACTIONS, chatCommands, type ChatCommandAction } from "./keys";
import { openAskChild } from "./open/openChat";

/** 名前をその場で変え始める所（チャットの見出しの名前・子チャットの上の帯が、描いている間だけ置く。そのチャットの名前を出していなければ false） */
export const chatRenameRequests = commandHandler<[chatId: number]>();

/** 押したキーに付いている、チャットに効く操作（どれにも合わなければ null） */
export const chatCommandOf = (e: Parameters<typeof matchKeyOf>[0]): ChatCommandAction | null => CHAT_COMMAND_ACTIONS.find((a) => matchKeyOf(e, chatCommands[a])) ?? null;

/**
 * チャットに操作する（右クリックの項目と同じ。動いたら true、アーカイブ済みで何もしなければ false）:
 * 子チャットを作成 = 右の欄に新しい子チャットのタブを開く・アーカイブ = 確かめてから（bulk は一緒にアーカイブするチャット。アーカイブ済みは飛ばす）・
 * 名前を変更 = rename（行の名前の欄）か、見出し・子チャットの帯の名前。どれもなければ名前を聞くダイアログ
 */
export function runChatCommand(action: ChatCommandAction, chat: Chat, { bulk, rename }: { bulk?: readonly Chat[]; rename?: () => void } = {}): boolean {
  if (action === "archive") {
    const targets = (bulk ?? [chat]).filter((c) => !c.archived_at);
    if (targets.length === 0) return false;
    void confirmArchiveChats(targets).catch(reportFailure("アーカイブできませんでした"));
  } else if (action === "newChild") {
    if (chat.archived_at) return false;
    openAskChild({ parentId: chat.id, eventId: null, quote: "" });
  } else if (rename) rename();
  else if (!chatRenameRequests.run(chat.id)) void askChatName(chat);
  return true;
}

/** 名前を聞いて変える（見出しを隠している・名前を出さない画面（ノートのチャット）のとき。タスクのチャットは番号を欄の前に固定で出し、名前だけを直す） */
async function askChatName(chat: Chat): Promise<void> {
  const prefix = chat.task ? formatTaskNumber(chat.task.number) : undefined;
  const answer = await prompt({ title: "チャットの名前を変更", label: "名前", initial: chat.title, prefix, confirmLabel: "変更", maxLength: CHAT_TITLE_MAX });
  if (answer) await chatsApi.renameChat(chat.id, answer.value.trim()).catch(reportFailure("名前を変更できませんでした"));
}
