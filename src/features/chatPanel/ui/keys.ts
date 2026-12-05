// chatPanel のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf で読む）。
// 右の欄を閉じるキーは panel の panelKeys.close（欄の決まりの closeButton にも渡す）
import { localKey } from "@/foundation/ui/commands";

export const chatPanelKeys = {
  /**
   * チャットの画面の右の欄で、ピントが中にある（どこにもピントがなければ、最後に右の欄を押した）とき。ページの中を探すキー（page.find）より先に受ける。
   * ノート・ファイルの編集はエディタの検索の欄を開き、子チャットはその画面のチャットの検索（conversation.find）に任せる。エディタの中ではエディタが受ける
   */
  findInSide: localKey({ id: "chatPanel.findInSide", title: "右の欄のタブの中を検索", keys: "mod+f", where: "右の欄" }),
};
