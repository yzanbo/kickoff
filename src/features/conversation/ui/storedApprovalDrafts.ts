// 回答待ちのカードの書きかけ（質問の入力・拒否の理由）を残す形と解析・差し替え（純粋。storage.ts が読むので、React・ほかの機能を読まない）
import type { Attachment } from "@shared/chat/types";
import { attachmentsOrEmpty } from "@shared/chat/storedAttachments";
import { isRecord } from "@shared/foundation/record";

/** 質問の 1 問の入力（選んだラベル（「その他」は OTHER）・「その他」の文・アップロードできた添付） */
export interface StoredQuestionEntry {
  selected: string[];
  other: string;
  attachments: Attachment[];
}

/** 質問のカードの書きかけ（図を見ている選択肢とアップロードの途中は、画面を開いている間だけのものなので残さない） */
export interface QuestionDraft {
  kind: "question";
  step: number;
  folded: boolean;
  /** 質問の位置の順（まだ触っていない・空に戻した質問は null） */
  entries: (StoredQuestionEntry | null)[];
}

/** 承認の拒否の欄の書きかけ（denying = 拒否の欄を開いていたか。「戻る」で閉じても文と添付は残す） */
export interface DenyDraft {
  kind: "deny";
  denying: boolean;
  message: string;
  attachments: Attachment[];
}

export type ApprovalDraft = QuestionDraft | DenyDraft;

/** 1 つのチャットの書きかけ（承認の ID → その承認の入力。1 つのチャットに回答待ちが並ぶことがあるため） */
export type ApprovalDrafts = Readonly<Record<string, ApprovalDraft>>;

export const NO_APPROVAL_DRAFTS: ApprovalDrafts = Object.freeze({});

const stringsOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

function parseEntry(value: unknown): StoredQuestionEntry | null {
  if (!isRecord(value)) return null;
  return { selected: stringsOf(value.selected), other: typeof value.other === "string" ? value.other : "", attachments: attachmentsOrEmpty(value.attachments) };
}

/** 残しておいた 1 つの承認の書きかけ（種類の分からない・形の合わないものは null = 捨てる。足りない項目は初めの値で埋める） */
export function parseApprovalDraft(value: unknown): ApprovalDraft | null {
  if (!isRecord(value)) return null;
  if (value.kind === "question") {
    const step = typeof value.step === "number" && Number.isInteger(value.step) && value.step >= 0 ? value.step : 0;
    const entries = Array.isArray(value.entries) ? value.entries.map(parseEntry) : [];
    return { kind: "question", step, folded: value.folded === true, entries };
  }
  if (value.kind === "deny") {
    return { kind: "deny", denying: value.denying === true, message: typeof value.message === "string" ? value.message : "", attachments: attachmentsOrEmpty(value.attachments) };
  }
  return null;
}

const isBlankEntry = (e: StoredQuestionEntry | null) => !e || (e.selected.length === 0 && e.other === "" && e.attachments.length === 0);

/** 残すまでもない書きかけか（初めの値と同じ。残さずに消す） */
function isBlankDraft(draft: ApprovalDraft): boolean {
  if (draft.kind === "deny") return !draft.denying && draft.message === "" && draft.attachments.length === 0;
  return draft.step === 0 && !draft.folded && draft.entries.every(isBlankEntry);
}

/** 質問の書きかけの空の問いを null にし、末尾の null を落とす（同じ入力なら同じ JSON になるように） */
function tidy(draft: ApprovalDraft): ApprovalDraft {
  if (draft.kind === "deny") return draft;
  const entries = draft.entries.map((e) => (isBlankEntry(e) ? null : e));
  while (entries.length > 0 && entries[entries.length - 1] === null) entries.pop();
  return { ...draft, entries };
}

/** 1 つの承認の書きかけを差し替える（null・初めの値と同じなら消す。変わらなければ同じ表） */
export function withApprovalDraft(drafts: ApprovalDrafts, id: string, draft: ApprovalDraft | null): ApprovalDrafts {
  const next = draft && !isBlankDraft(draft) ? tidy(draft) : null;
  if (next === null) {
    if (!(id in drafts)) return drafts;
    const { [id]: _removed, ...rest } = drafts;
    return rest;
  }
  return { ...drafts, [id]: next };
}

const EMPTY_DENY: DenyDraft = { kind: "deny", denying: false, message: "", attachments: [] };
const EMPTY_QUESTION: QuestionDraft = { kind: "question", step: 0, folded: false, entries: [] };
const EMPTY_ENTRY: StoredQuestionEntry = { selected: [], other: "", attachments: [] };

/** 拒否の欄の書きかけを一部だけ変える（まだないか種類が違えば、閉じた空の欄から） */
export function patchDenyDraft(prev: ApprovalDraft | undefined, patch: Partial<Omit<DenyDraft, "kind">>): DenyDraft {
  return { ...(prev?.kind === "deny" ? prev : EMPTY_DENY), ...patch };
}

/** 質問の index 番目の入力（「その他」の文・添付）を一部だけ変える（アップロードが終わったときに欄が外れていても、店から直に足すため） */
export function patchQuestionEntry(prev: ApprovalDraft | undefined, index: number, patch: Partial<StoredQuestionEntry>): QuestionDraft {
  const draft = prev?.kind === "question" ? prev : EMPTY_QUESTION;
  const entries = Array.from({ length: Math.max(draft.entries.length, index + 1) }, (_, i) => draft.entries[i] ?? null);
  entries[index] = { ...(entries[index] ?? EMPTY_ENTRY), ...patch };
  return { ...draft, entries };
}
