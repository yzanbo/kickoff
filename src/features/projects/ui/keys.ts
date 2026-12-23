// projects のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// アイコンの文字の欄で決めるキーは欄のキー（fieldKeys.commit）、案内のダイアログを閉じるキーはダイアログのキー（dialogKeys.close）を読む
import { fixedKey, localKey } from "@/foundation/ui/commands";

export const projectsKeys = {
  /** 右クリックの「プロジェクトを変更」の横に開く、移動先のプロジェクトの検索欄で（合うものがなければ、書いた名前で新しいプロジェクトを作る） */
  pickFirst: localKey({ id: "projects.pickFirst", title: "絞り込んだ先頭のプロジェクトへ移す", keys: "Enter", where: "移動先の検索欄" }),
  /** ツールバーの画面のボタンを押すとき（別ウィンドウで開ける画面だけ）。クリックと一緒の操作で、見るだけ */
  openViewInWindowByClick: fixedKey({ id: "projects.openViewInWindowByClick", title: "画面を別ウィンドウで開く", keys: "mod+click", where: "ツールバーのボタン" }),
};
