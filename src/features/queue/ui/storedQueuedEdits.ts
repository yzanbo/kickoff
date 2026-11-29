// 送信待ちの指示の書き直しの書きかけ（チャットごとに、指示の ID → 書いている文・残す添付・足した添付）を残す形と解析
// （純粋。storage.ts が読むので、React・ほかの機能を読まない）
import type { Attachment } from "@shared/chat/types";
import { parseAttachments } from "@shared/chat/storedAttachments";

/** 書き直している途中の 1 件（attachments = 元の添付のうち残すもの・added = 書き直しの欄で足してアップロードできたもの） */
export interface QueuedDraft {
  text: string;
  attachments: Attachment[];
  added: Attachment[];
}

/** 1 つのチャットの書き直し（指示の ID → 書きかけ。ある = その指示の書き直しの欄を開いている） */
export type QueuedEdits = Readonly<Record<string, QueuedDraft>>;

export const NO_QUEUED_EDITS: QueuedEdits = Object.freeze({});

const attachmentsOf = (value: unknown): Attachment[] => [...(parseAttachments(value) ?? [])];

/** 残しておいた書き直し（オブジェクトでなければ undefined = ない。文のない項目は捨てる） */
export function parseQueuedEdits(value: unknown): QueuedEdits | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return Object.fromEntries(
    Object.entries(value).flatMap(([id, v]) => {
      if (typeof v !== "object" || v === null) return [];
      const d = v as Record<string, unknown>;
      if (typeof d.text !== "string") return [];
      return [[id, { text: d.text, attachments: attachmentsOf(d.attachments), added: attachmentsOf(d.added) }] as const];
    }),
  );
}

/** 送信待ちの一覧（ids）にない指示の書き直しを消す（送られた・消された。変わらなければ同じ表） */
export function pruneQueuedEdits(edits: QueuedEdits, ids: ReadonlySet<string>): QueuedEdits {
  const keys = Object.keys(edits);
  if (keys.every((id) => ids.has(id))) return edits;
  return Object.fromEntries(keys.filter((id) => ids.has(id)).map((id) => [id, edits[id]] as const));
}
