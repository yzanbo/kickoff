// 送信待ちの指示の書き直しの書きかけ（チャットごとに、指示の ID → 書いている文・残す添付・足した添付）を残す形と解析
// （純粋。storage.ts が読むので、React・ほかの機能を読まない）
import type { Attachment } from "@shared/chat/types";
import { attachmentsOrEmpty } from "@shared/chat/storedAttachments";
import { isRecord } from "@shared/foundation/record";

/** 書き直している途中の 1 件（attachments = 元の添付のうち残すもの・added = 書き直しの欄で足してアップロードできたもの） */
export interface QueuedDraft {
  text: string;
  attachments: Attachment[];
  added: Attachment[];
  /** どの回に開いた欄か（開くたびに変わる。閉じる前に始めたアップロードを、開き直した欄に入れないために使う） */
  opened: string;
}

/** 1 つのチャットの書き直し（指示の ID → 書きかけ。ある = その指示の書き直しの欄を開いている） */
export type QueuedEdits = Readonly<Record<string, QueuedDraft>>;

export const NO_QUEUED_EDITS: QueuedEdits = Object.freeze({});

/** 残しておいた 1 件の書き直し（文のないものは null = 捨てる） */
export function parseQueuedDraft(value: unknown): QueuedDraft | null {
  if (!isRecord(value) || typeof value.text !== "string") return null;
  return { text: value.text, attachments: attachmentsOrEmpty(value.attachments), added: attachmentsOrEmpty(value.added), opened: typeof value.opened === "string" ? value.opened : "" };
}
