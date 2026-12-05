// snippets（定型文）のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）
import { localKey } from "@/foundation/ui/commands";

export const snippetsKeys = {
  /** 定型文の編集欄（帯の追加・管理のダイアログ・設定の「定型文」）の中で。保存できないとき（本文が空・範囲を選んでいない・保存中）は何もしない */
  save: localKey({ id: "snippets.save", title: "定型文を保存", keys: "mod+Enter" }),
  /** 定型文の編集欄の中で。書きかけを消して閉じる（パネル・ダイアログを閉じるキーには渡さない） */
  cancel: localKey({ id: "snippets.cancel", title: "定型文の編集をやめる", keys: "Escape" }),
};
