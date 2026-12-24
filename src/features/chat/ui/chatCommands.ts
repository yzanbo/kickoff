// キーと ⌘K で動かすチャットの操作（子チャットを作成・名前を変更・アーカイブ。どれも既定のキーはない）: 宣言・押したキーがどれか・相手のチャット・チャットに操作する・名前をその場で変え始める所
import { Archive, MessageSquarePlus, Pencil } from "lucide-react";
import { chatLabelParts } from "@shared/chat/chatLabel";
import { CHAT_TITLE_MAX, type Chat } from "@shared/chat/types";
import { commandHandler, matchKeyOf, type Command, type CommandContext } from "@/foundation/ui/commands";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { definePoint } from "@/foundation/ui/points";
import { chatsApi } from "./api/chats";
import { confirmArchiveChats } from "./chatActions";
import { openAskChild } from "./open/openChat";
import { knownChat } from "./store/knownChats";

/** チャットに効く操作のうち、キーを付けられるもの（右クリックの「子チャットを作成…」「名前を変更」「アーカイブ」と同じ） */
export const CHAT_COMMAND_ACTIONS = ["newChild", "rename", "archive"] as const;
export type ChatCommandAction = (typeof CHAT_COMMAND_ACTIONS)[number];

/** いま見ているチャットを決める所（chatPanel が登録する。ピントのある画面・欄の見ているタブから決め、なければ null） */
export interface ShownChatSource {
  readonly id: string;
  shownChatId(ctx: CommandContext): number | null;
}
export const shownChatSources = definePoint<ShownChatSource>("shownChatSources");

/** いま見ているチャット（登録した所が決めた ID の、知っているチャット。なければ undefined。⌘K の定型文の行の相手も） */
export function shownChatOf(ctx: CommandContext): Chat | undefined {
  for (const source of shownChatSources.items()) {
    const id = source.shownChatId(ctx);
    if (id !== null) return knownChat(id);
  }
  return undefined;
}

/** その操作が、そのチャットに効くか（アーカイブ済みのチャットには子チャットを作らず、アーカイブもしない。runChatCommand と同じ） */
const appliesTo = (action: ChatCommandAction, chat: Chat): boolean => action === "rename" || !chat.archived_at;

/**
 * キーはいま見ているチャットに効かせる（サイドバーの行・ボードのカードにピントがあれば、その行のチャット。chatList の chatItemProps が先に受ける。
 * アーカイブは選んでいるチャット全部）。⌘K の行は相手のチャットの名前を添え、選んだらそのチャットに効かせる（見ていない・効かないなら出さない）
 */
const chatCommand = (action: ChatCommandAction, id: string, title: string, icon: Command["icon"], keywords: string): Command => ({
  id,
  title,
  group: "操作",
  icon,
  keywords,
  windows: "both",
  run: (ctx) => {
    const chat = shownChatOf(ctx);
    return chat ? runChatCommand(action, chat) : false;
  },
  paletteTarget: (ctx) => {
    const chat = shownChatOf(ctx);
    return chat && appliesTo(action, chat) ? { name: chatLabelParts(chat, "ui").name, run: () => void runChatCommand(action, chat) } : null;
  },
});

/** チャットに効く操作（既定のキーはなく、利用者がキーを付ける。⌘K にも出す） */
export const chatCommands: Record<ChatCommandAction, Command> = {
  newChild: chatCommand("newChild", "chat.newChild", "子チャットを作成", MessageSquarePlus, "こちゃっとをさくせい kochattowosakusei こちゃっと kochatto さくせい sakusei つくる tsukuru new child chat subchat"),
  rename: chatCommand("rename", "chat.rename", "チャットの名前を変更", Pencil, "ちゃっとのなまえをへんこう chattononamaewohenkou なまえ namae へんこう henkou かえる kaeru rename title"),
  archive: chatCommand("archive", "chat.archive", "チャットをアーカイブ", Archive, "あーかいぶ akaibu aakaibu しまう shimau archive"),
};

/** 名前をその場で変え始める所（チャットの見出しの名前・子チャットの系譜の行が、描いている間だけ置く。そのチャットの名前を出していなければ false） */
export const chatRenameRequests = commandHandler<[chatId: number]>();

/** 押したキーに付いている、チャットに効く操作（どれにも合わなければ null） */
export const chatCommandOf = (e: Parameters<typeof matchKeyOf>[0]): ChatCommandAction | null => CHAT_COMMAND_ACTIONS.find((a) => matchKeyOf(e, chatCommands[a])) ?? null;

/**
 * チャットに操作する（右クリックの項目と同じ。動いたら true、アーカイブ済みで何もしなければ false）:
 * 子チャットを作成 = 右の欄に新しい子チャットのタブを開く・アーカイブ = 確かめてから（bulk は一緒にアーカイブするチャット。アーカイブ済みは飛ばす。
 * onSettled は済んだものを受ける。confirmArchiveChats）・名前を変更 = rename（行の名前の欄）か、見出し・子チャットの系譜の行の名前。どれもなければ名前を聞くダイアログ
 */
export function runChatCommand(
  action: ChatCommandAction,
  chat: Chat,
  { bulk, rename, onSettled }: { bulk?: readonly Chat[]; rename?: () => void; onSettled?: (done: readonly Chat[]) => void } = {},
): boolean {
  if (action === "archive") {
    const targets = bulk ?? [chat];
    // 全部がアーカイブ済みなら戻すことになるので渡さない（混ざっていれば、まだのものだけをアーカイブする）
    if (targets.every((c) => c.archived_at)) return false;
    void confirmArchiveChats(targets, { onSettled });
  } else if (action === "newChild") {
    if (chat.archived_at) return false;
    openAskChild({ parentId: chat.id, eventId: null, quote: "" });
  } else if (rename) rename();
  else if (!chatRenameRequests.run(chat.id)) void askChatName(chat);
  return true;
}

/** 名前を聞いて変える（見出しを隠している・名前を出さない画面（ノートのチャット）のとき。タスクのチャットは番号を欄の前に固定で出し、名前だけを直す） */
async function askChatName(chat: Chat): Promise<void> {
  const prefix = chatLabelParts(chat, "ui").task?.number;
  const answer = await prompt({ title: "チャットの名前を変更", label: "名前", initial: chat.title, prefix, confirmLabel: "変更", maxLength: CHAT_TITLE_MAX });
  if (answer) await chatsApi.renameChat(chat.id, answer.value.trim()).catch(reportFailure("名前を変更できませんでした"));
}
