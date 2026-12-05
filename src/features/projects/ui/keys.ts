// projects のその場所だけで効くキー（キーの登録の一覧に contributes.ts が入れる。部品は matchKeyOf・useCommandKeys で読む）。
// タグの候補を選ぶ・決めるキーは候補の一覧のキー（pickerKeys）、アイコンの文字の欄で決めるキーは欄のキー（fieldKeys.commit）、
// 案内のダイアログを閉じるキーはダイアログのキー（dialogKeys.close）を読む
import { localKey } from "@/foundation/ui/commands";

export const projectsKeys = {
  /** 右クリックの「プロジェクトを変更」の横に開く、移動先のプロジェクトの検索欄で（合うものがなければ、書いた名前で新しいプロジェクトを作る） */
  pickFirst: localKey({ id: "projects.pickFirst", title: "絞り込んだ先頭のプロジェクトへ移す", keys: "Enter" }),
  /** プロジェクトの編集の「タグ」の欄で、候補が出ていないとき（候補が出ていれば、候補を決めるキー picker.pick で選んだ候補を足す） */
  addTag: localKey({ id: "projects.addTag", title: "書いたタグを足す", keys: "Enter" }),
  /** プロジェクトの編集の「タグ」の欄で、候補を閉じているとき（ほかのプロジェクトで使っているタグを候補に出す） */
  openTagSuggestions: localKey({ id: "projects.openTagSuggestions", title: "タグの候補を出す", keys: "ArrowDown" }),
  /** プロジェクトの編集の「タグ」の欄で、候補を出しているとき（候補だけを閉じ、ダイアログを閉じるキーには渡さない） */
  closeTagSuggestions: localKey({ id: "projects.closeTagSuggestions", title: "タグの候補を閉じる", keys: "Escape" }),
};
