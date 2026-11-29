// 書き直している預かった指示（チャットごとに 1 つ）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import type { Attachment } from "@shared/chat/types";
import { parseAttachments } from "@shared/chat/storedAttachments";

/** 入力欄で書き直している預かった指示（書いている文と添付は storage の heldEditText・heldEditAttachments） */
export interface HeldEdit {
  /** 預かった指示の ID */
  id: string;
  /** 送る順番（1 から。帯に「n 件目」と出す） */
  position: number;
  /** 書き直しを始めたときの文と添付 */
  text: string;
  attachments: Attachment[];
}

/** 残しておいた書き直し（形が合わなければ undefined = ない） */
export function parseHeldEdit(value: unknown): HeldEdit | null | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || typeof v.position !== "number" || typeof v.text !== "string") return undefined;
  return { id: v.id, position: v.position, text: v.text, attachments: [...(parseAttachments(v.attachments) ?? [])] };
}
