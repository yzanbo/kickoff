// 書き直している預かった指示（チャットごとに 1 つ）を残す形と解析（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import type { Attachment } from "@shared/chat/types";
import { attachmentsOrEmpty } from "@shared/chat/storedAttachments";
import { isRecord } from "@shared/foundation/record";

/** 入力欄で書き直している預かった指示（書いている文と添付は storage の heldEditText・heldEditAttachments） */
export interface HeldEdit {
  /** 預かった指示の ID */
  id: string;
  /** 送る順番（1 から。書き直しの行に「n 件目」と出す） */
  position: number;
  /** 書き直しを始めたときの文と添付 */
  text: string;
  attachments: Attachment[];
}

/** 残しておいた書き直し（形が合わなければ undefined = ない） */
export function parseHeldEdit(value: unknown): HeldEdit | null | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.position !== "number" || typeof value.text !== "string") return undefined;
  return { id: value.id, position: value.position, text: value.text, attachments: attachmentsOrEmpty(value.attachments) };
}
