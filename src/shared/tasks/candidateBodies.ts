// タスク候補の入力と答えの型（ルートの本文。ルートは src/shared/tasks/contract.ts）
import type { CandidateState } from "./types";

/**
 * タスク候補を入れる（_candidates/見出し/タイトル.md。content は本文）。
 * create_folder: タスクの置き場のフォルダが消えていても、新しく作って入れる（省いて消えていれば 409 の FOLDER_MISSING）。
 * numbered: 仮の名前で作る。同じ名前があれば断らずに番号を付け（「…-2」）、見出しのフォルダがなければ作らずに断る（名前を変えたあとの前の名前で頼まれても、空のフォルダを作り直さないように）
 */
export interface NewCandidateBody {
  title: string;
  heading?: string | null;
  content?: string;
  numbered?: boolean;
  create_folder?: boolean;
}

/** タスク候補の名前を変える（path はタスク候補のフォルダからの相対・title は .md を除いた新しい名前。フォルダはそのまま） */
export interface CandidateMoveBody {
  path: string;
  title: string;
}

/** タスク候補のフォルダを作る（heading = タスク候補のフォルダからの相対。「a/b」で入れ子。途中のフォルダも作る。numbered・create_folder は NewCandidateBody と同じ） */
export interface NewCandidateFolderBody {
  heading: string;
  numbered?: boolean;
  create_folder?: boolean;
}

/** タスク候補のフォルダの名前を変える（name は最後の 1 つの名前。ほかのフォルダへは動かさない） */
export interface CandidateFolderRenameBody {
  heading: string;
  name: string;
}

/** 作った・名前を変えたあとのタスク候補のフォルダ（使えない文字を置き換えたあとの、タスク候補のフォルダからの相対） */
export interface CandidateFolderRef {
  heading: string;
}

/** タスク候補の状態を変える（取消には cancel_reason が要る。open で戻す） */
export interface CandidatePatch {
  path: string;
  state: CandidateState;
  cancel_reason?: string;
}
