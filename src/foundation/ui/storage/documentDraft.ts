// まだ保存していない文書の書きかけの、保存の形（ノート・コードの ui/storage.ts の draft が使う。読み書きの決まりは document/draftKeeper.ts）
import { json, type Shape } from "./settings";

/** まだ保存していない書きかけ */
export interface DocumentDraft {
  /** 書いたもの */
  text: string;
  /** 書き始めたときの文書の指紋（いまの文書と違えば、ほかで変わっている） */
  hash: string;
}

function parseDocumentDraft(value: unknown): DocumentDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { text, hash } = value as Record<string, unknown>;
  return typeof text === "string" && typeof hash === "string" ? { text, hash } : undefined;
}

/** 文書の書きかけ（null は書きかけなし = キーごと消す。形の合わないものは捨てる） */
export const documentDraft = (): Shape<DocumentDraft | null> => json<DocumentDraft | null>(parseDocumentDraft, null, (v) => v === null);
