// 控え（DB の管理の情報を、タスクのフォルダの .kickoff-task.json とタスク候補の .kickoff-candidate.json に書き出したもの）。
// DB が正で、ふだんは読まない（読むのは、名前の変わったフォルダの番号を知るときと、取り込み待ちを控えから戻すとき、起動したときの前の版の書き直しだけ）。
// 書くときは「.」で始まる別の名前に書いてから置き換える（書きかけを読ませない。ノートの見張りも「.」で始まるものは知らせない）。
// 読むときは「ない」「読めた」「読めない（壊れた・形が違う）」「新しすぎる（新しい Kickoff が書いた）」を分ける。読めない控えは取り込むときに別の名前で残し、
// 新しすぎる控えは上書きしない（どちらも、取り込んだあとに書き直す控えで中身を消さないため）
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { TaskGitHubLink } from "@shared/tasks/githubLinks";
import type { TaskReview, TaskReviewFinding, TaskReviewViewpoint } from "@shared/tasks/reviews";
import type { TaskStepList } from "@shared/tasks/steps";
import { ACTORS, CANDIDATE_STATES, type TaskRef, type TaskStep } from "@shared/tasks/types";
import type { TaskWait } from "@shared/tasks/waits";
import { CANDIDATE_BACKUP_FILE, TASK_BACKUP_FILE, taskNameOf } from "@shared/tasks/names";
import { isDirectory } from "@/foundation/core/system/paths";
import { olderTaskBackupSchema } from "./backupLegacy";
import { findingsBackupOf, reviewsBackupOf } from "./backupReviews";
import { backupHeadSchema, TASK_BACKUP_VERSION, taskBackupSchema, type TaskBackup } from "./backupSchema";
import type { TaskBranchRecord } from "./db/taskBranches";
import type { TaskRow } from "./db/tasks";

const actor = z.enum(ACTORS);
const time = z.string().max(40);

/** 控えを読んだ結果（version は読んだ控えに書いてあった版。新しすぎる控えの number は、頭から読めたときだけ） */
export type TaskBackupRead =
  | { kind: "none" }
  | { kind: "ok"; backup: TaskBackup; version: number }
  | { kind: "unreadable" }
  | { kind: "too_new"; version: number; number: number | null };

/** 控えの中身を、頭の版で読み方を選んで読む（前の版は読み替え、いまの版はいまの形。どれも形が合わなければ読めない） */
export function parseTaskBackup(text: string): TaskBackupRead {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: "unreadable" };
  }
  const head = backupHeadSchema.safeParse(json);
  if (!head.success) return { kind: "unreadable" };
  const { version } = head.data;
  if (version > TASK_BACKUP_VERSION) return { kind: "too_new", version, number: head.data.number ?? null };
  const parsed = version === TASK_BACKUP_VERSION ? taskBackupSchema.safeParse(json) : olderTaskBackupSchema.safeParse(json);
  return parsed.success ? { kind: "ok", backup: parsed.data, version } : { kind: "unreadable" };
}

/** タスクのフォルダの控えを読む（ファイルがなければ「ない」。ほかの読めない理由は「読めない」） */
export async function readTaskBackup(folderPath: string): Promise<TaskBackupRead> {
  let text: string;
  try {
    text = await fs.readFile(path.join(folderPath, TASK_BACKUP_FILE), "utf8");
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? { kind: "none" } : { kind: "unreadable" };
  }
  return parseTaskBackup(text);
}

/** 控えの頭の版（頭が読めなければ null。中まで読まずに版だけ見る = 控えを書くたび・起動したときに、いまの版の控えを全部読み直さないため） */
export function backupVersionOf(text: string): number | null {
  try {
    const head = backupHeadSchema.safeParse(JSON.parse(text));
    return head.success ? head.data.version : null;
  } catch {
    return null;
  }
}

/**
 * 中のいちばん新しい時刻（キーが at か …_at の文字列。ミリ秒。読めない時刻は数えず、なければ 0）。キーで拾うので、時刻の欄を足しても数え漏れない。
 * 前の版の読み替えは、ない時刻を中の時刻から作るので、同じ DB から書いた控えは、DB の中身より新しくならない
 */
export function latestTimeOf(value: unknown): number {
  let latest = 0;
  const walk = (v: unknown, key: string | null): void => {
    if (typeof v === "string") {
      const t = key !== null && (key === "at" || key.endsWith("_at")) ? Date.parse(v) : Number.NaN;
      if (t > latest) latest = t;
    } else if (Array.isArray(v)) for (const x of v) walk(x, key);
    else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(value, null);
  return latest;
}

/** 控えの番号（読めた控えと、頭から番号の読めた新しすぎる控え。名前の変わったフォルダを見つける・次の番号を決めるのに使う） */
export const backupNumberOf = (read: TaskBackupRead): number | null => (read.kind === "ok" ? read.backup.number : read.kind === "too_new" ? read.number : null);

/** 控えに書くレビュー・GitHub の紐づけ・ブランチの記録・完了待ち（どれも DB の中身のまま） */
export interface BackupExtras {
  reviews: readonly TaskReview[];
  viewpoints: readonly TaskReviewViewpoint[];
  findings: readonly TaskReviewFinding[];
  githubLinks: readonly TaskGitHubLink[];
  branches: readonly TaskBranchRecord[];
  waits: readonly TaskWait[];
}

/** 控えの中身（いまの DB の中身から作る。リストは作った順、ステップは並びのまま全部、レビューの記録と観点と指摘も書く） */
export const taskBackupOf = (
  t: TaskRow,
  lists: readonly TaskStepList[],
  steps: readonly TaskStep[],
  refs: readonly TaskRef[],
  history: TaskBackup["history"],
  { reviews, viewpoints, findings, githubLinks, branches, waits }: BackupExtras,
): TaskBackup => ({
  kind: "kickoff-task",
  version: TASK_BACKUP_VERSION,
  number: t.number,
  name: taskNameOf(t.folder),
  state: t.state,
  state_changed_at: t.state_changed_at,
  cancel_reason: t.cancel_reason,
  impl_workplace_kind: t.impl_workplace_kind,
  impl_worktree_path: t.impl_worktree_path,
  step_lists: lists.map(({ kind, number, finding_count, created_at, used_at, confirmed_at }) => ({ kind, number, finding_count, created_at, used_at, confirmed_at })),
  steps: steps.flatMap(({ text, list_id, is_goal, checked_at, checked_by }) => {
    const list = lists.findIndex((l) => l.id === list_id);
    return list < 0 ? [] : [{ text, list, goal: is_goal, checked_at, checked_by }];
  }),
  reviews: reviewsBackupOf(reviews, viewpoints),
  findings: findingsBackupOf(findings),
  github_links: githubLinks.map(({ host, repo, kind, number, url, created_at }) => ({ host, repo, kind, number, url, created_at })),
  branches: [...branches],
  refs: refs.map(({ kind, target, memo }) => ({ kind, target, memo })),
  waits: waits.map(({ number, reason, created_at }) => ({ number, reason, created_at })),
  history,
});

/** タスク候補の記録の中身（CandidateEventDetail と同じ形） */
const candidateEventDetail = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("added"), path: z.string().min(1) }),
  z.object({ kind: z.literal("moved"), from: z.string().min(1), to: z.string().min(1) }),
]);

const candidateBackupSchema = z.object({
  kind: z.literal("kickoff-candidate"),
  version: z.literal(1),
  items: z.array(z.object({ path: z.string().min(1), state: z.enum(CANDIDATE_STATES), cancel_reason: z.string().nullable(), state_changed_at: time })),
  // 候補の記録（path はいまのタスク候補のフォルダからの相対）。記録を書く前の控えにはないので、なければ空として読む
  events: z.array(z.object({ path: z.string().min(1), actor, at: time, detail: candidateEventDetail })).default([]),
});
export type CandidateBackup = z.infer<typeof candidateBackupSchema>;

/** JSON を置き換えて書く（同じフォルダの「.」で始まる別の名前に書いてから rename。失敗したら書きかけを消す） */
async function writeJsonReplacing(file: string, value: unknown): Promise<void> {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    await fs.rename(temp, file);
  } catch (err) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** 読めない控えを、取り込んだあとに書き直す控えで消さないよう、同じフォルダの別の名前（「.」で始まる）へ移す。移した名前を返す */
export async function keepUnreadableBackup(folderPath: string, stamp: string): Promise<string> {
  const kept = `.kickoff-task.unreadable-${stamp.replace(/[^0-9A-Za-z]/g, "")}.json`;
  await fs.rename(path.join(folderPath, TASK_BACKUP_FILE), path.join(folderPath, kept));
  return kept;
}

/**
 * タスクのフォルダに控えを書く（フォルダがなければ書かない）。いまの控えが新しすぎる（新しい Kickoff が書いた）なら書かない
 * （同じノートのフォルダを前の Kickoff と新しい Kickoff で使うと、前の Kickoff が新しい形の中身を消すため。DB が正なので、ここでは書かなくてよい）
 */
export async function writeTaskBackup(folderPath: string, backup: TaskBackup): Promise<void> {
  if (!(await isDirectory(folderPath))) return;
  const file = path.join(folderPath, TASK_BACKUP_FILE);
  const version = await fs.readFile(file, "utf8").then(backupVersionOf, () => null);
  if (version !== null && version > TASK_BACKUP_VERSION) return;
  await writeJsonReplacing(file, backup);
}

/**
 * 前の版の控えを、DB の中身（current。書き直すと決まってから作る）でいまの版に書き直す（起動したとき。前の版の読み替えに頼る控えを残さない）。
 * 控えのいちばん新しい時刻が DB の中身より新しければ書き直さない（同じノートのフォルダを使うほかの Kickoff（開発版など）があとから書いた中身を、
 * 古い DB の中身で消さないため）。いまの版・新しすぎる・ない・読めない控えには触らない（いまの版は頭だけ読む）。書き直したら true
 */
export async function refreshOutdatedBackup(folderPath: string, current: () => TaskBackup | null): Promise<boolean> {
  const file = path.join(folderPath, TASK_BACKUP_FILE);
  const text = await fs.readFile(file, "utf8").catch(() => null);
  const version = text === null ? null : backupVersionOf(text);
  if (text === null || version === null || version >= TASK_BACKUP_VERSION) return false;
  const read = parseTaskBackup(text);
  const fromDb = read.kind === "ok" ? current() : null;
  if (read.kind !== "ok" || fromDb === null || latestTimeOf(read.backup) > latestTimeOf(fromDb)) return false;
  await writeJsonReplacing(file, fromDb);
  return true;
}

/** タスク候補に控えを書く（タスク候補がなければ書かない） */
export async function writeCandidateBackup(candidatePath: string, backup: CandidateBackup): Promise<void> {
  if (await isDirectory(candidatePath)) await writeJsonReplacing(path.join(candidatePath, CANDIDATE_BACKUP_FILE), backup);
}
