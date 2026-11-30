// 画面に残しておいた添付（localStorage の JSON）を読み直すときの形の確かめ。チャット欄の下書きと承認・質問の書きかけが同じ判定を使う
import type { Attachment } from "./types";

/** 残しておいた添付の 1 つが使える形か（ノートはパスと写した時刻、取ったものは出どころと時刻が要る） */
function isStoredAttachment(value: unknown): value is Attachment {
  if (typeof value !== "object" || value === null) return false;
  const a = value as Record<string, unknown>;
  if (typeof a.id !== "string" || typeof a.name !== "string" || typeof a.mime !== "string" || typeof a.size !== "number") return false;
  if (a.kind === "file") return true;
  if (a.kind === "note") return typeof a.note === "string" && typeof a.taken_at === "string";
  return a.kind === "capture" && typeof a.source === "object" && a.source !== null && typeof a.taken_at === "string";
}

/** 残しておいた添付の列（配列でなければ undefined、形の合わない要素は捨てる） */
export function parseAttachments(value: unknown): readonly Attachment[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(isStoredAttachment);
}

/** 書きかけの中に残しておいた添付の列（配列でなければ空。形の合わない要素は捨てる） */
export const attachmentsOrEmpty = (value: unknown): Attachment[] => [...(parseAttachments(value) ?? [])];
