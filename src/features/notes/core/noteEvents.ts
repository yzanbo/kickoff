// ノートの操作の知らせの形（NoteService が操作の中から同期で、知らせの notes より前に登録の順で呼ぶ。上の機能はノートの API の on… で受ける）。
// パスはどれもノートのフォルダからの相対。AI に見せないノートの操作では出さない

/** ノート・フォルダを作った・外から入れた */
export interface NoteCreated {
  project_id: number;
  path: string;
  dir: boolean;
}
/** ノートを動かした */
export interface NoteMoved {
  project_id: number;
  from: string;
  to: string;
}
/** ノートをほかのプロジェクト（共通のノートを含む）のノートのフォルダへ動かした（project_id は元のプロジェクト） */
export interface NoteMovedAcross extends NoteMoved {
  to_project_id: number;
}
/** ノートをゴミ箱へ入れた（trash_id は入れたゴミ箱の行） */
export interface NoteTrashed {
  project_id: number;
  path: string;
  trash_id: string;
}
