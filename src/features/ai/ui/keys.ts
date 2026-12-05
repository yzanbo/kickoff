// ai のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// 開いたメニューの中を動く・閉じるキーは、メニューの宣言（kit/keys の menuKeys）を読む
import { localKey } from "@/foundation/ui/commands";

export const aiKeys = {
  /** チャット欄の選択（モデル・推論の深さ・権限モードなど）のボタンにピントがあり、メニューが閉じているとき（メニューは上に開く） */
  openOptionMenu: localKey({ id: "ai.openOptionMenu", title: "選択のメニューを開く", keys: ["ArrowUp", "ArrowDown"], where: "チャット欄の選択", typing: false }),
};
