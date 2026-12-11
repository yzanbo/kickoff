// snippets（定型文）のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const snippetsKeys = {
  /** 定型文の編集欄（定型文の列の追加・管理のダイアログ・設定の「定型文」）の中で。保存できないとき（本文が空・範囲を選んでいない・保存中）は何もしない */
  save: localKey({ id: "snippets.save", title: "定型文を保存", keys: "mod+Enter", where: "定型文の編集欄", required: true }),
  /** 定型文の編集欄の中で。書きかけを消して閉じる（パネル・ダイアログを閉じるキーには渡さない） */
  cancel: localKey({ id: "snippets.cancel", title: "定型文の編集をやめる", keys: "Escape", where: "定型文の編集欄", required: true }),
  /** チャット欄の定型文の列のチップを押すとき（ふつうに押すと入力欄に入れる）。クリックと一緒の操作で、見るだけ */
  sendByClick: fixedKey({ id: "snippets.sendByClick", title: "入れずにすぐ送る", keys: "mod+click", where: "定型文のチップ" }),
};
