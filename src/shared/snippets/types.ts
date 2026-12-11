// 定型文（チャット欄の定型文の列から入力欄に入れる・すぐ送る、よく使う文。一覧は 1 つで、1 件ずつ使う範囲を持つ）

/**
 * 定型文を使う範囲。all_projects ならすべてのプロジェクト（共通のチャットも）で、project_ids・tags は空。
 * そうでなければ、選んだプロジェクト（共通も選べる）と、選んだタグの付いたプロジェクトのどれかに当たれば使う。
 * どちらも空なら「使うプロジェクトなし」（選んだプロジェクトが全部消えた。どこの定型文の列にも出ない）
 */
export interface SnippetScope {
  all_projects: boolean;
  /** 使うプロジェクト（ゴミ箱のプロジェクトは出さない。コアは残しておき、戻すとまた出る） */
  project_ids: number[];
  /** 使うタグ（プロジェクトのタグと同じ文字。あとからタグを付けたプロジェクトも入る） */
  tags: string[];
}

/** 定型文（snippets の表と、範囲の snippet_scopes の表） */
export interface Snippet {
  id: number;
  scope: SnippetScope;
  /** 定型文の列のボタンに出す短い名前（null なら本文の 1 行目） */
  label: string | null;
  /** 入力欄に入れる文 */
  text: string;
  /** 並び順（すべての定型文で 1 つの並び。小さいほど左・上） */
  position: number;
  created_at: string;
  updated_at: string;
}

/** 名前の長さの上限 */
export const SNIPPET_LABEL_MAX = 40;
/** 本文の長さの上限 */
export const SNIPPET_TEXT_MAX = 20_000;
/** 範囲に選べるプロジェクト・タグの数の上限（それぞれ） */
export const SNIPPET_SCOPE_MAX = 500;

/** 定型文を作る本文（label が null なら本文の 1 行目を名前に見せる。範囲は空にできない） */
export interface NewSnippetBody {
  scope: SnippetScope;
  label: string | null;
  text: string;
}

/** 定型文を変える本文（書いた項目だけ変える。scope は丸ごと置き換える） */
export type SnippetPatch = Partial<NewSnippetBody>;

/** AI が定型文の編集欄に入れて開くよう頼んだ中身（保存は利用者。project_id は頼んだチャットのプロジェクト = ダイアログで見せる定型文の範囲） */
export interface SnippetFormRequest {
  project_id: number;
  label: string | null;
  text: string;
  scope: SnippetScope;
}
