// chat のキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。チャットに効く操作（子チャットを作成など）は chatCommands.ts
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const chatKeys = {
  /**
   * 既読と未読を切り替える（チャットの画面で、一番下にいるかによらず効く。サイドバーでは選んだチャット（選んでいなければピントのある行）。
   * 右クリックの項目にも添える）
   */
  readToggle: localKey({ id: "chat.readToggle", title: "既読と未読を切り替える", keys: "mod+shift+u", where: ["チャットの画面", "サイドバー"] }),
  /** チャットの中のファイルのリンクを押すとき（ふつうに押すと右の欄に開く。screen/fileLinks の openByClick）。クリックと一緒の操作で、見るだけ */
  openFileByClick: fixedKey({ id: "chat.openFileByClick", title: "ファイルの画面で開く", keys: "mod+click", where: "会話のファイルのリンク" }),
};
