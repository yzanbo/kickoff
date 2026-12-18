// 控え（DB の管理の情報を、タスクのフォルダの .kickoff-task.json とタスク候補の .kickoff-candidate.json に書き出したもの）。
// DB が正で、ふだんは読まない（読むのは、名前の変わったフォルダの番号を知るときと、取り込み待ちを控えから戻すときだけ）。
// 書くときは「.」で始まる別の名前に書いてから置き換える（書きかけを読ませない。ノートの見張りも「.」で始まるものは知らせない）
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { TASK_STATES } from "@shared/chat/chatTask";
import { TASK_GITHUB_LINK_KINDS, type TaskGitHubLink } from "@shared/tasks/githubLinks";
import { historyFromLegacy, LEGACY_TASK_STATES, taskStateFromLegacy } from "@shared/tasks/legacyStates";
import { FINDING_ENTRY_KINDS, FINDING_STATUSES, REVIEW_STATUSES, REVIEW_WORKPLACE_KINDS, type TaskReview, type TaskReviewFinding } from "@shared/tasks/reviews";
import { STEP_KINDS } from "@shared/tasks/steps";
import { ACTORS, CANDIDATE_STATES, TASK_REF_KINDS, type TaskRef, type TaskStep } from "@shared/tasks/types";
import { TASK_WORKPLACE_KINDS } from "@shared/tasks/workplace";
import { CANDIDATE_BACKUP_FILE, TASK_BACKUP_FILE, taskNameOf } from "@shared/tasks/names";
import { isDirectory } from "@/foundation/core/system/paths";
import type { TaskRow } from "./db/tasks";

const actor = z.enum(ACTORS);
const time = z.string().max(40);

/** 作業場所の種類とパスの組が DB の制約（ワークツリーのときだけパスがある）に合うか */
const pairMatches = (kind: string | null, worktreePath: string | null): boolean => (kind === "worktree") === (worktreePath !== null);

const reviewBackupSchema = z
  .object({
    review_number: z.number().int().positive(),
    impl_round: z.number().int().positive().default(1),
    status: z.enum(REVIEW_STATUSES),
    workplace_kind: z.enum(REVIEW_WORKPLACE_KINDS).nullable().default(null),
    worktree_path: z.string().min(1).nullable().default(null),
    finding_count: z.number().int().nonnegative().nullable().default(null),
    started_at: time,
    completed_at: time.nullable().default(null),
  })
  // 種類とパスの組が DB の task_reviews の制約に合わないものは、その回の作業場所だけを未記録として読む（回・指摘はほかと同じく戻す）
  .transform((r) => (pairMatches(r.workplace_kind, r.worktree_path) ? r : { ...r, workplace_kind: null, worktree_path: null }));

const findingEntryBackupSchema = z.object({
  review_number: z.number().int().positive().nullable().default(null),
  kind: z.enum(FINDING_ENTRY_KINDS),
  note: z.string().nullable().default(null),
  actor,
  created_at: time,
});

/** 状態（いまの 16 個と、前の Kickoff が書いた古い状態。古い状態は読むときにいまの状態へ割り当てる。legacyStates.ts） */
const stateSchema = z.enum([...TASK_STATES, ...LEGACY_TASK_STATES]);

const findingBackupSchema = z.object({
  first_review_number: z.number().int().positive().nullable().default(null),
  title: z.string().min(1),
  body: z.string().default(""),
  evidence: z.string().nullable().default(null),
  status: z.enum(FINDING_STATUSES),
  resolution: z.string().nullable().default(null),
  selected_for_fix: z.boolean().default(false),
  created_by: actor,
  updated_by: actor,
  created_at: time,
  updated_at: time,
  entries: z.array(findingEntryBackupSchema).default([]),
});

const taskBackupSchema = z
  .object({
    kind: z.literal("kickoff-task"),
    version: z.literal(1),
    number: z.number().int().positive(),
    name: z.string(),
    state: stateSchema,
    state_changed_at: time,
    cancel_reason: z.string().nullable(),
    steps_confirmed_at: time.nullable(),
    // 回とリストを持つ前の控えは、全部が 1 回目の実行のリスト（DB の移行と同じ読み方）
    round: z.number().int().positive().default(1),
    // 古い控えの「レビュー指摘を直したあとの再レビュー待ち」の印（いまは実装後レビュー修正済みの状態で表すので、状態へ写して捨てる）
    needs_re_review: z.boolean().default(false),
    impl_workplace_kind: z.enum(TASK_WORKPLACE_KINDS).nullable().default(null),
    impl_worktree_path: z.string().min(1).nullable().default(null),
    steps: z.array(
      z.object({
        text: z.string().min(1),
        round: z.number().int().positive().default(1),
        kind: z.enum(STEP_KINDS).default("run"),
        checked_at: time.nullable(),
        checked_by: actor.nullable(),
      }),
    ),
    // 旧控え（reviews がない）と新控え（reviews が配列）を見分けるため optional にする（旧控えだけ history から完了回数を引き継ぐ）
    reviews: z.array(reviewBackupSchema).optional(),
    findings: z.array(findingBackupSchema).default([]),
    github_links: z
      .array(
        z.object({
          host: z.string().min(1),
          repo: z.string().min(1),
          kind: z.enum(TASK_GITHUB_LINK_KINDS),
          number: z.number().int().positive(),
          url: z.string().min(1),
          created_at: time,
        }),
      )
      .default([]),
    refs: z.array(z.object({ kind: z.enum(TASK_REF_KINDS), target: z.string().min(1), memo: z.string().nullable() })),
    history: z.array(z.object({ from: stateSchema, to: stateSchema, reason: z.string().nullable(), actor, at: time })),
  })
  // 古い状態はいまの状態へ割り当て、種類とパスの組が DB の tasks の制約に合わないものは、実装した作業場所だけを未記録として読む（ほかは戻す。未記録はチャットから補う）
  .transform(({ needs_re_review, ...b }) => {
    const states = { ...b, state: taskStateFromLegacy(b.state, needs_re_review), history: historyFromLegacy(b.history) };
    return pairMatches(b.impl_workplace_kind, b.impl_worktree_path) ? states : { ...states, impl_workplace_kind: null, impl_worktree_path: null };
  });
export type TaskBackup = z.infer<typeof taskBackupSchema>;

/** 控えの中身（いまの DB の中身から作る。ステップは並びのまま全部の回、レビューの回と指摘も書く） */
export const taskBackupOf = (
  t: TaskRow,
  steps: readonly TaskStep[],
  refs: readonly TaskRef[],
  history: TaskBackup["history"],
  reviews: readonly TaskReview[] = [],
  findings: readonly TaskReviewFinding[] = [],
  githubLinks: readonly TaskGitHubLink[] = [],
): TaskBackup => ({
  kind: "kickoff-task",
  version: 1,
  number: t.number,
  name: taskNameOf(t.folder),
  state: t.state,
  state_changed_at: t.state_changed_at,
  cancel_reason: t.cancel_reason,
  steps_confirmed_at: t.steps_confirmed_at,
  round: t.round,
  impl_workplace_kind: t.impl_workplace_kind,
  impl_worktree_path: t.impl_worktree_path,
  steps: steps.map(({ text, round, kind, checked_at, checked_by }) => ({ text, round, kind, checked_at, checked_by })),
  reviews: reviews.map(({ review_number, impl_round, status, workplace_kind, worktree_path, finding_count, started_at, completed_at }) => ({
    review_number,
    impl_round,
    status,
    workplace_kind,
    worktree_path,
    finding_count,
    started_at,
    completed_at,
  })),
  findings: findings.map(({ first_review_number, title, body, evidence, status, resolution, selected_for_fix, created_by, updated_by, created_at, updated_at, entries }) => ({
    first_review_number,
    title,
    body,
    evidence,
    status,
    resolution,
    selected_for_fix,
    created_by,
    updated_by,
    created_at,
    updated_at,
    entries: entries.map(({ review_number, kind, note, actor: by, created_at: at }) => ({ review_number, kind, note, actor: by, created_at: at })),
  })),
  github_links: githubLinks.map(({ host, repo, kind, number, url, created_at }) => ({ host, repo, kind, number, url, created_at })),
  refs: refs.map(({ kind, target, memo }) => ({ kind, target, memo })),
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

/** 読めて形の合う控えだけを返す（ない・壊れた・形の違うものは null） */
async function readJson<T>(file: string, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const parsed = schema.safeParse(JSON.parse(await fs.readFile(file, "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** タスクのフォルダに控えを書く（フォルダがなければ書かない） */
export async function writeTaskBackup(folderPath: string, backup: TaskBackup): Promise<void> {
  if (await isDirectory(folderPath)) await writeJsonReplacing(path.join(folderPath, TASK_BACKUP_FILE), backup);
}

export const readTaskBackup = (folderPath: string): Promise<TaskBackup | null> => readJson(path.join(folderPath, TASK_BACKUP_FILE), taskBackupSchema);

/** タスク候補に控えを書く（タスク候補がなければ書かない） */
export async function writeCandidateBackup(candidatePath: string, backup: CandidateBackup): Promise<void> {
  if (await isDirectory(candidatePath)) await writeJsonReplacing(path.join(candidatePath, CANDIDATE_BACKUP_FILE), backup);
}
