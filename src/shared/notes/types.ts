// ノート（プロジェクトごとのノートのフォルダの中の Markdown。保存先はプロジェクトの外。設定の notes_dir の下に、プロジェクトごとのフォルダを作る）
import type { NoteArea } from "./areas";

/** ノートのフォルダの中の 1 件（パスはノートのフォルダからの相対。区切りは /） */
export interface NoteEntry {
  path: string;
  /** フォルダか */
  dir: boolean;
  /** 最後に変えた時刻（ISO 8601） */
  modified_at: string;
}

/** 守るフォルダ（名前の変更・移動・ゴミ箱を断る。まだないものも入る） */
export interface FixedNoteFolder {
  path: string;
  /** 動かせない理由（画面の鍵の説明） */
  reason: string;
}

/** 中身があるはずなのに見つからない守るフォルダ（Kickoff の外で消した・名前を変えた・動かした。画面が知らせる） */
export interface MissingNoteFolder {
  path: string;
  /** 画面の名前 */
  label: string;
  /** 元のフォルダは戻っていないが、新しいフォルダができている（元のフォルダを戻す前に、中身を移してもらう） */
  recreated: boolean;
}

/** プロジェクトのノートの一覧（GET /api/projects/:id/notes） */
export interface NoteList {
  /** このプロジェクトのノートのフォルダ（絶対パス） */
  dir: string;
  /** フォルダがあるか（まだ 1 つもノートを作っていなければ、ない） */
  exists: boolean;
  /** フォルダとファイル（パスの順。隠しファイルは hidden で頼んだときだけで、隠しフォルダの中は出さない） */
  entries: NoteEntry[];
  /** 多すぎて途中で切った */
  truncated: boolean;
  /** 守るフォルダ（コアも断る。画面は鍵の印と、選べない項目に使う） */
  fixed: FixedNoteFolder[];
  /** 見つからない守るフォルダ（× で閉じたものは入れない） */
  missing: MissingNoteFolder[];
}

/** ノートの保存先の既定（GET /api/notes/defaults。設定の画面で、まだ選んでいないときに出す） */
export interface NoteDefaults {
  /** 設定の notes_dir が null のときに使う親フォルダ（製品版と開発版で別） */
  default_dir: string;
  /** 設定の common_notes_dir が null のときの共通のノートのフォルダ（いまの親フォルダの下の _common） */
  common_default_dir: string;
  /** 共通のノート（Kickoff が用意する見えないプロジェクト）の id。使えないときは null（理由は common_unavailable） */
  common_project_id: number | null;
  /** 共通のノートを使えない理由（使えるなら null） */
  common_unavailable: CommonNotesUnavailable | null;
  /** AI に見せないノートを使えない理由（使えるなら null） */
  ai_hidden_unavailable: AiHiddenNotesUnavailable | null;
}

/** AI に見せないノートを使えない理由（フォルダ _ai-hidden が AI に渡す場所（プロジェクトのフォルダ・ノートのフォルダ・共通のフォルダ）と重なった） */
export interface AiHiddenNotesUnavailable {
  /** 画面に出す文 */
  message: string;
  /** フォルダが重なったプロジェクト（共通も。重なりでなければ null） */
  project_id: number | null;
}

/** 共通のノートを使えない理由（フォルダが利用者のプロジェクトと重なった・フォルダを作れない・付け替えられない） */
export interface CommonNotesUnavailable {
  /** 画面に出す文 */
  message: string;
  /** フォルダが重なったプロジェクト（重なりでなければ null） */
  project_id: number | null;
}

/**
 * そのフォルダをノートのフォルダにしているプロジェクト（GET /api/notes/users。新しいプロジェクトのダイアログ・プロジェクトの設定で、
 * ほかのプロジェクトとノートのフォルダが被っていると知らせる。まだノートのフォルダを決めていないプロジェクトは数えない）
 */
export interface NoteDirUsers {
  project_ids: number[];
}

/** ノートの中の文で見つかった行（GET /api/notes/search。⌘K の「ノート内の文言」）。text は行の文（長ければ前後を切る）、match_start / match_end は text の中の見つかった所 */
export interface NoteSearchHit {
  project_id: number;
  /** どの置き場のノートか */
  area: NoteArea;
  /** ノートのフォルダからの相対パス */
  path: string;
  line: number;
  text: string;
  match_start: number;
  match_end: number;
}

/** ノートの中の文を探した結果（多すぎれば途中で切る） */
export interface NoteSearchResult {
  hits: NoteSearchHit[];
  truncated: boolean;
}

/** 作った・動かしたノート（ノートのフォルダからの相対パス） */
export interface NoteRef {
  path: string;
}

/** ノートの拡張子（新しいノート・チャットから作るノート） */
export const NOTE_EXTENSION = ".md";

/** AI のフォルダの整理案の 1 件（名前の変更・ほかのフォルダへの移動。行き先のフォルダがなければ動かすときに作る） */
export interface NotePlanMove {
  from: string;
  to: string;
  /** なぜそうするか（短い文） */
  reason: string;
}

/** AI のノートのフォルダの整理案（POST /api/projects/:id/notes/ai-plan。動かしはしない。skipped は、ないノート・重なる行き先など、使えなかった案の数） */
export interface NotePlan {
  moves: NotePlanMove[];
  skipped: number;
}

/** Finder から入れた結果（POST /api/projects/:projectId/notes/import） */
export interface NoteImportResult {
  /** 入れたもの（置き場のフォルダからの相対パスと、フォルダか。頼んだ順。ぶつかって聞くときは空） */
  imported: { path: string; dir: boolean }[];
  /** conflict が ask のとき、行き先に同じ名前があったもの（名前。1 つでもあれば何も入れずに返す） */
  conflicts: string[];
  /** 「.」で始まる名前なので入れなかったもの（元の絶対パス。隠しファイルは見るだけで、ノートの一覧で扱わないため） */
  skipped: string[];
  /** 入れられなかったもの（元の絶対パスと理由。ほかは入れる） */
  failed: { source: string; message: string }[];
  /**
   * 写して入れたので、macOS のゴミ箱へ入れてほしい元（絶対パス。別のディスク・元の場所を書き換えられないとき。写しは中のファイルの数と大きさを確かめた）。
   * コアは元を消さない（途中で失敗しても元が残り、ゴミ箱からなら戻せるように）。copy のときは空
   */
  trash_sources: string[];
}
