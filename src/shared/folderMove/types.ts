// フォルダの引っ越しの結果（コアと画面の両方が読む）

/** 引っ越しの状態（done = 済んだ / pending = まだ / outside = 開発版なので、製品版のノートを動かさない） */
export type FolderMoveState = "done" | "pending" | "outside";

/** ノートのフォルダ 1 つの結果（同じフォルダを使うプロジェクトは 1 つにまとめる） */
export interface FolderMoveUnit {
  project_ids: number[];
  /** 知らせに出す名前（プロジェクトの名前。いくつもあれば「・」でつなぐ） */
  name: string;
  state: FolderMoveState;
  /** まだの理由（済んでいれば null） */
  reason: string | null;
  /** 見つからない古いフォルダ（あれば「フォルダがないまま済ませる」を選べる） */
  missing: string[];
  /** 名前がぶつかって、決まった名前にできなかったもの */
  conflicts: string[];
  /** この起動で動かしたか（前に済んでいたものは false） */
  moved: boolean;
}

/** 画面の上の知らせの元 */
export interface FolderMoveStatus {
  /** 済んだこと（閉じるまで、起動し直しても残す。閉じた・知らせることがなければ null） */
  finished: { names: string[]; conflicts: string[] } | null;
  /** 済んでいない単位（閉じると、次の起動まで出さない） */
  waiting: FolderMoveUnit[];
  /** 引っ越しを始められなかった理由（始められたなら null） */
  failed: string | null;
}

/** 引っ越しの記録と控えを置くフォルダ（保存先からの相対） */
export const FOLDER_MOVE_FOLDER = "folder-move";
