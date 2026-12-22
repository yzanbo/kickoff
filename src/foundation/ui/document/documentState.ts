// 文書（開いて保存するもの）の様子の決め方。useDocument が使う純粋な部分

/** 文書の中身と指紋 */
export interface DocumentFile {
  content: string;
  hash: string;
}

/** まだ保存していない書きかけ（書いたものと、書き始めたときの指紋） */
export interface DocumentDraft {
  text: string;
  hash: string;
}

/**
 * 文書の様子（loading = 読み込み中 / saved = 保存済み / dirty = 書いた・まだ保存していない / saving = 保存中 /
 * conflict = ほかで変わっていて保存していない / error = 読み込み・保存の失敗）
 */
export type DocumentStatus = "loading" | "saved" | "dirty" | "saving" | "conflict" | "error";

/**
 * 読み込んだ中身から書き始める。書きかけが残っていれば戻す: 書き始めたときと指紋が同じなら dirty、違えば（ほかで変わった）conflict。
 * conflict のときの保存の元（base）は、書き始めたときの指紋のまま持つ（いまの指紋に替えると、⌘S がほかの変更を黙って上書きする）。
 * 書きかけがない・読み込んだ中身と同じなら saved（dropDraft: 残った書きかけを消す）
 */
export function startDocument(file: DocumentFile, draft: DocumentDraft | null): { base: DocumentFile; text: string; status: "saved" | "dirty" | "conflict"; dropDraft: boolean } {
  const base = { content: file.content, hash: file.hash };
  if (!draft || draft.text === file.content) return { base, text: file.content, status: "saved", dropDraft: draft !== null };
  if (draft.hash === file.hash) return { base, text: draft.text, status: "dirty", dropDraft: false };
  return { base: { content: file.content, hash: draft.hash }, text: draft.text, status: "conflict", dropDraft: false };
}

/** 書いたあとの様子（conflict は選んでもらうまでそのまま。保存したものと同じに戻れば saved） */
export function statusAfterEdit(status: DocumentStatus, text: string, base: DocumentFile): DocumentStatus {
  if (status === "conflict") return status;
  return text === base.content ? "saved" : "dirty";
}

/**
 * ほかで変わったかもしれない中身が届いたとき: 指紋も中身も同じなら何もしない（自分の保存も同じ指紋）。
 * 書いた文と同じ中身・書き始めたときの指紋に戻った中身なら、書いた文はそのまま、保存の元だけを替える（adopt。
 * 2 か所で開いた文書の片方で保存したとき、同じ文のもう片方もそろう）。
 * 書きかけがなければ黙って読み直し、書きかけがあれば conflict にして選んでもらう
 */
export function freshAction(base: DocumentFile, text: string, fresh: DocumentFile): "none" | "adopt" | "reload" | "conflict" {
  if (fresh.hash === base.hash) return fresh.content === base.content ? "none" : "adopt";
  if (text === fresh.content) return "adopt";
  return text === base.content ? "reload" : "conflict";
}

/** 書きかけを残せなかったときの知らせ（保存場所の上限など。保存するまで、閉じると消える） */
export const DRAFT_LOST_TEXT = "書きかけを残せません。閉じると消えるので、保存してください";

/** 残す書きかけ（保存したものと同じなら null = 消す） */
export function draftOf(text: string, base: DocumentFile): DocumentDraft | null {
  return text === base.content ? null : { text, hash: base.hash };
}

/**
 * ほかで当てた書き込み（edit。繰り返しても同じ結果になる書き換え）を、開いている文書の保存の元と書きかけにも当てる。from は当てる前のファイルの指紋（分からなければ null）、
 * to は当てたあとの指紋。保存の元が from か to のときだけ当てる（それ以外は null = 指紋のつながりが切れたので、外の変更の知らせに任せる）。
 * 届いた中身（loadedHash）がこの書き込みのあとの指紋なら、ほかで変わったのはこの書き込みだけなので conflict を解く
 */
export function rebaseDocument(
  doc: { base: DocumentFile; text: string; status: DocumentStatus; loadedHash: string | null },
  edit: (text: string) => string,
  from: string | null,
  to: string,
): { base: DocumentFile; text: string; status: DocumentStatus; changedOnDisk: boolean } | null {
  if (doc.base.hash !== to && doc.base.hash !== from) return null;
  const base = { content: edit(doc.base.content), hash: to };
  const text = edit(doc.text);
  const changedOnDisk = doc.status === "conflict" && doc.loadedHash !== null && doc.loadedHash !== to;
  if (changedOnDisk || doc.status === "saving") return { base, text, status: doc.status, changedOnDisk };
  return { base, text, status: text === base.content ? "saved" : "dirty", changedOnDisk };
}
