// ノートの操作の知らせの形（NoteService が操作の中から同期で、知らせの notes より前に登録の順で呼ぶ。上の機能はノートの API の on… で受ける）。
// パスはどれもノートのフォルダからの相対。AI に見せないノートの操作では出さない
import type { Actor } from "@shared/foundation/actors";

/**
 * 作った・動かしたのは人か AI か（操作の入口で決める: 画面・スマホのルートは人、AI のツールは AI。ほかの機能の中の操作や、
 * 失敗して元へ戻すときなど、人か AI かを言えないときは null）
 */
type ByActor = { by: Actor | null };

/** ノート・フォルダを作った・外から入れた */
export interface NoteCreated extends ByActor {
  project_id: number;
  path: string;
  dir: boolean;
}
/** ノートを動かした */
export interface NoteMoved extends ByActor {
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
