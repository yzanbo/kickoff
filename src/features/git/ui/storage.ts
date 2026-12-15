// git の画面の保存（キーは kickoff:git:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { defineSettings, family, flag, number, text } from "@/foundation/ui/storage";

export const storage = defineSettings("git", {
  /** 作業場所ごとの、コミットのメッセージの書きかけ（キーは「プロジェクト:ワークツリーのフォルダ」。コミットした・空にした・プロジェクトを消したら消す。useCommitActions.ts） */
  commitMessage: family(text(), { ids: true }),
  /** 変更の一覧を木で出すか */
  changesTree: flag(true),
  /** コミットの詳細の変わったファイルを一覧で出すか（初めは木） */
  commitFilesTree: flag(),
  commitFilesWidth: number(260),
  /** 履歴の上のコミットの表の高さ（割合 %） */
  historySplit: number(43),
  /** 履歴の画面の左の一覧（ブランチ・リモート・タグ・退避）を閉じているか（履歴のボタンの行のいちばん左のボタンで開閉） */
  historyListHidden: flag(),
});
