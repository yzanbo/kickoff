// chat のキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）
import { commandHandler, fixedKey, localKey, type Command, type CommandContext } from "@/foundation/ui/commands";

export const chatKeys = {
  /**
   * 既読と未読を切り替える（チャットの画面で、一番下にいるかによらず効く。サイドバーでは選んだチャット（選んでいなければピントのある行）。
   * 右クリックの項目にも添える）
   */
  readToggle: localKey({ id: "chat.readToggle", title: "既読と未読を切り替える", keys: "mod+shift+u", where: ["チャットの画面", "サイドバー"] }),
  /** チャットの中のファイルのリンクを押すとき（ふつうに押すと右の欄に開く。screen/fileLinks の openByClick）。クリックと一緒の操作で、見るだけ */
  openFileByClick: fixedKey({ id: "chat.openFileByClick", title: "ファイルの画面で開く", keys: "mod+click", where: "会話のファイルのリンク" }),
};

/** チャットに効く操作のうち、キーを付けられるもの（右クリックの「子チャットを作成…」「名前を変更」「アーカイブ」と同じ） */
export const CHAT_COMMAND_ACTIONS = ["newChild", "rename", "archive"] as const;
export type ChatCommandAction = (typeof CHAT_COMMAND_ACTIONS)[number];

/** いま見ているチャットで受ける所（chatPanel の shownChat.ts が置く。相手のチャットがなければ false） */
export const shownChatCommands = commandHandler<[action: ChatCommandAction, ctx: CommandContext]>();

const chatCommand = (action: ChatCommandAction, id: string, title: string): Command => ({ id, title, windows: "both", run: (ctx) => shownChatCommands.run(action, ctx) });

/**
 * チャットに効く操作（既定のキーはなく、⌘K には出さない。利用者がキーを付ける）。サイドバーの行・ボードのカードにピントがあれば、
 * その行のチャット（chatList の chatItemProps が先に受ける。アーカイブは選んでいるチャット全部）。ほかはいま見ているチャット
 */
export const chatCommands: Record<ChatCommandAction, Command> = {
  newChild: chatCommand("newChild", "chat.newChild", "子チャットを作成"),
  rename: chatCommand("rename", "chat.rename", "チャットの名前を変更"),
  archive: chatCommand("archive", "chat.archive", "チャットをアーカイブ"),
};
