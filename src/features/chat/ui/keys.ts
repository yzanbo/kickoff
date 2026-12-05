// chat のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）
import { localKey } from "@/foundation/ui/commands";

export const chatKeys = {
  /** 既読と未読を切り替える（チャットの画面で、一番下にいるかによらず効く。右クリックの項目にも添える） */
  readToggle: localKey({ id: "chat.readToggle", title: "既読と未読を切り替える", keys: "mod+shift+u" }),
};
