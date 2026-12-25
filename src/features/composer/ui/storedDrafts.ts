// composer が残すものの形と解析（storage.ts が読む。パッケージ・React・ほかの機能を読まない）
import type { Attachment, ChatRestrictionsBody, GitHubLink } from "@shared/chat/types";
import { parseAttachments } from "@shared/chat/storedAttachments";
import { isRecord } from "@shared/foundation/record";
import { parseWorktreeBase, type NewWorktree } from "@shared/foundation/worktreeBase";
import { PROVIDER_IDS, type ChatOptions, type ProviderId } from "@shared/settings/types";

export const NO_ATTACHMENTS: readonly Attachment[] = [];

/** 下書きにまだ入っていない添付（アップロードの途中か、失敗）。ファイルは始めたウィンドウだけが持つので、ほかのウィンドウには名前と大きさだけを見せる（draftFiles.ts） */
export interface WaitingFile {
  /** チップのキー */
  key: string;
  name: string;
  mime: string;
  size: number;
  /** アップロードしているウィンドウの ID（thisWindowId） */
  window: string;
  /** 失敗した理由（なければ途中） */
  error?: string;
}

export const NO_WAITING: readonly WaitingFile[] = [];

/** 送る前の新しいチャット（下書き）。タブ（kind: "new"）は同じキーでこれを指すだけ（newChatDrafts.ts） */
export interface NewChatDraft {
  /** 下書きのキー（タブのキーと同じ） */
  key: string;
  projectId: number;
  /** 作成先のグループ（グループの＋から始めた・サイドバーでグループへ落とした） */
  group?: number;
  /** 作成先のグループ名（タブに出す。パネルの中で分かりしだい入れる） */
  groupName?: string;
  /** 始める作業場所のワークツリーのフォルダ（なければ本体） */
  worktree?: string;
  /** 送ったときに新しく作るワークツリー（worktree とはどちらか一方。元は、決めたときに見えていたものを残す） */
  newWorktree?: NewWorktree;
  /** 書いている途中の文 */
  text: string;
  /** 送る前の添付（アップロード済み。外すまで残す） */
  attachments?: Attachment[];
  /** アップロードの途中・失敗した添付（どのウィンドウからも見えるように残す） */
  waiting?: WaitingFile[];
  /** 送る前に付けた名前（送ったらその名前のチャットになる） */
  title?: string;
  /** サイドバーの「固定」に出すか（送ったら、できたチャットも固定する） */
  pinned?: boolean;
  /** 初めに入力欄に入れたもの（送信待ちの指示・GitHub から始めたとき。案内と結び付ける issue に使う。chat の NewChatSeed と同じ形） */
  seed?: { text: string; attachments: Attachment[]; github?: GitHubLink };
  /** 送ったら最初の作業の前に直につなぐタスク（タスクの「＋」・一覧の右クリックの「新しいチャット」から始めた。名前は見せるだけ） */
  task?: DraftTask;
  /** 送って取りやめたときに選んでいたもの（ここから始め、既定は当てない。ふつうの下書きにはない） */
  picks?: DraftPicks;
}

/** 下書きの初めの選択（使う AI・モデルなど・制限） */
export interface DraftPicks {
  provider: ProviderId;
  options: ChatOptions;
  restrictions: ChatRestrictionsBody;
}

/** 下書きをつなぐタスク（番号と、上に見せる名前） */
export interface DraftTask {
  number: number;
  name: string;
}

/** 残しておいたつなぐタスク（形が合わなければ捨てる） */
function parseDraftTask(value: unknown): DraftTask | undefined {
  const t = value as Partial<DraftTask> | null | undefined;
  return t && typeof t.number === "number" && Number.isSafeInteger(t.number) && t.number > 0 && typeof t.name === "string" ? { number: t.number, name: t.name } : undefined;
}

/** 残しておいた選択（知らない AI・形の合わないものは捨て、既定から始める） */
function parsePicks(value: unknown): DraftPicks | undefined {
  const { provider, options, restrictions } = (value ?? {}) as Partial<DraftPicks>;
  const isObject = (v: unknown) => typeof v === "object" && v !== null;
  return provider !== undefined && PROVIDER_IDS.includes(provider) && options && isObject(options) && restrictions && isObject(restrictions) ? { provider, options, restrictions } : undefined;
}

/** 残しておいた、まだ入っていない添付（形が合わないものは捨てる） */
function parseWaiting(value: unknown): WaitingFile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v: unknown): WaitingFile[] => {
    if (!isRecord(v)) return [];
    const { key, name, mime, size, window, error } = v;
    if (typeof key !== "string" || typeof name !== "string" || typeof mime !== "string" || typeof size !== "number" || typeof window !== "string") return [];
    return [{ key, name, mime, size, window, ...(typeof error === "string" ? { error } : {}) }];
  });
}

/** 残しておいた新しく作るワークツリー（形が合わなければ捨てる） */
function parseNewWorktree(value: unknown): NewWorktree | undefined {
  const { branch, base } = (value ?? {}) as Partial<Record<keyof NewWorktree, unknown>>;
  if (typeof branch !== "string" || branch === "") return undefined;
  const parsed = parseWorktreeBase(base);
  return parsed || base === null ? { branch, base: parsed } : undefined;
}

export const NO_DRAFTS: readonly NewChatDraft[] = [];

/** 残しておいた下書きの列（キー・プロジェクトのないものは捨て、添付は使える形だけ） */
export function parseNewChatDrafts(value: unknown): readonly NewChatDraft[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((v: unknown): NewChatDraft[] => {
    const d = v as Partial<NewChatDraft> | null;
    if (!d || typeof d.key !== "string" || typeof d.projectId !== "number") return [];
    const attachments = parseAttachments(d.attachments);
    const { task: storedTask, newWorktree: storedWorktree, seed: storedSeed, picks: storedPicks, waiting: storedWaiting, ...rest } = d;
    // 前の形は、新しいワークツリーのブランチの名前だけを seed に持つ（元は決まっていない）
    const { newWorktreeBranch: oldBranch, ...seed } = (storedSeed ?? {}) as NonNullable<NewChatDraft["seed"]> & { newWorktreeBranch?: unknown };
    const newWorktree = rest.worktree ? undefined : (parseNewWorktree(storedWorktree) ?? parseNewWorktree({ branch: oldBranch, base: null }));
    const task = parseDraftTask(storedTask);
    const picks = parsePicks(storedPicks);
    const waiting = parseWaiting(storedWaiting);
    return [{ ...rest, key: d.key, projectId: d.projectId, text: typeof d.text === "string" ? d.text : "", attachments: attachments ? [...attachments] : undefined, ...(storedSeed ? { seed } : {}), ...(newWorktree ? { newWorktree } : {}), ...(task ? { task } : {}), ...(picks ? { picks } : {}), ...(waiting.length > 0 ? { waiting } : {}) }];
  });
}
