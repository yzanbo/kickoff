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
import type { TaskReview, TaskReviewFinding, TaskReviewViewpoint } from "@shared/tasks/reviews";
import { STEP_LIST_KINDS, type TaskStepList } from "@shared/tasks/steps";
import { ACTORS, CANDIDATE_STATES, TASK_REF_KINDS, type TaskRef, type TaskStep } from "@shared/tasks/types";
import { TASK_WORKPLACE_KINDS } from "@shared/tasks/workplace";
import { CANDIDATE_BACKUP_FILE, TASK_BACKUP_FILE, taskNameOf } from "@shared/tasks/names";
import { isDirectory } from "@/foundation/core/system/paths";
import { findingBackupSchema, findingsBackupOf, pairMatches, restoredFindingOf, reviewBackupSchema, reviewsBackupOf } from "./backupReviews";
import { listsFromRounds, oneGoalPerList, stepListsProblem, type BackupStep } from "./backupSteps";
import { deriveLegacyReviews, reviewsFromRounds, type LegacyReview, type RestoredReview } from "./db/reviewLegacy";
import type { TaskRow } from "./db/tasks";
import { partForSide } from "./reviewRoundModel";

const actor = z.enum(ACTORS);
const time = z.string().max(40);

/** 状態（いまの 16 個と、前の Kickoff が書いた古い状態。古い状態は読むときにいまの状態へ割り当てる。legacyStates.ts） */
const stateSchema = z.enum([...TASK_STATES, ...LEGACY_TASK_STATES]);

const stepListBackupSchema = z
  .object({
    kind: z.enum(STEP_LIST_KINDS),
    number: z.number().int().positive(),
    finding_count: z.number().int().nonnegative().nullable().default(null),
    created_at: time,
    used_at: time.optional(),
    confirmed_at: time.nullable().default(null),
  })
  // いまのリストにした時刻のない控えは、作ったときにいまのリストにしたとみなす（同じ時刻なら後に作ったものが、いまのリスト）
  .transform(({ used_at, ...l }) => ({ ...l, used_at: used_at ?? l.created_at }));

const taskBackupSchema = z
  .object({
    kind: z.literal("kickoff-task"),
    version: z.literal(1),
    number: z.number().int().positive(),
    name: z.string(),
    state: stateSchema,
    state_changed_at: time,
    cancel_reason: z.string().nullable(),
    // リストを持つ前の控えの、いまの回の実行のリストを確定した時刻（いまはリストごとに持つので書かない。読み替えにだけ使う）
    steps_confirmed_at: time.nullable().optional(),
    // 回を持っていた控えの、いまの回（回を持つ前の控えは、全部が 1 回目。DB の移行と同じ読み方。いまは書かず、読み替えにだけ使う）
    round: z.number().int().positive().default(1),
    // 古い控えの「レビュー指摘を直したあとの再レビュー待ち」の印（いまは実装後レビュー修正済みの状態で表すので、状態へ写して捨てる）
    needs_re_review: z.boolean().default(false),
    impl_workplace_kind: z.enum(TASK_WORKPLACE_KINDS).nullable().default(null),
    impl_worktree_path: z.string().min(1).nullable().default(null),
    // リストを持つ前の控えにはないので、読むときに回から作る（backupSteps.ts の listsFromRounds）
    step_lists: z.array(stepListBackupSchema).optional(),
    steps: z.array(
      z.object({
        text: z.string().min(1),
        // 回を持っていた控えの回と種類（review = 回ごとのレビューの観点。読むときにレビューの記録へ移す）
        round: z.number().int().positive().default(1),
        kind: z.enum(["run", "review"]).default("run"),
        // 入っているリスト（step_lists の何番目か）と完了条件の印
        list: z.number().int().nonnegative().nullable().default(null),
        goal: z.boolean().default(false),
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
  // 古い状態はいまの状態へ割り当て、種類とパスの組が DB の tasks の制約に合わないものは、実装した作業場所だけを未記録として読む（ほかは戻す。未記録はチャットから補う）。
  // リストを持つ前の控えは回からリストを作り、リストの合わない控えは読まない（戻すと DB の制約で止まるため）。側を持つ前の控えのレビューの記録と回ごとの観点は、
  // 移行と同じ決まりで側を持つ記録へ移す（reviews がない旧控えだけ history から完了した回を引き継ぎ、reviews と二重に数えない）
  .transform(({ needs_re_review, steps_confirmed_at, step_lists, round, steps, reviews, findings, ...b }, ctx) => {
    const state = taskStateFromLegacy(b.state, needs_re_review);
    const history = historyFromLegacy(b.history);
    const at = history.reduce((first, h) => (h.at < first ? h.at : first), b.state_changed_at);
    const runs = steps.filter((st) => st.kind === "run");
    const problem = step_lists ? stepListsProblem(step_lists, runs) : null;
    if (problem !== null) {
      ctx.addIssue({ code: "custom", message: problem });
      return z.NEVER;
    }
    const listed = step_lists
      ? { step_lists, steps: oneGoalPerList(runs.map(({ round: _round, kind: _kind, list, ...st }): BackupStep => ({ ...st, list: list ?? 0 }))) }
      : listsFromRounds(runs, { round, state, steps_confirmed_at: steps_confirmed_at ?? null, at });
    const points = steps.flatMap((st) => (st.kind === "review" ? [{ text: st.text, round: st.round, checked_at: st.checked_by === null ? null : st.checked_at, checked_by: st.checked_by }] : []));
    const legacy = { round, state, at, stateChangedAt: b.state_changed_at };
    const restored: RestoredReview[] =
      reviews === undefined
        ? reviewsFromRounds(deriveLegacyReviews(history, round, state, b.state_changed_at), points, legacy)
        : reviews.every((r) => r.side !== undefined)
          ? reviews.map(({ side, impl_round: _round, ...r }) => ({ ...r, side: side!, viewpoints: r.viewpoints.map((v) => ({ ...v, part: partForSide(side!, v.part) })) }))
          : reviewsFromRounds(reviews.map(({ side: _side, viewpoints: _viewpoints, ...r }): LegacyReview => r), points, legacy);
    const states = { ...b, ...listed, reviews: restored, findings: findings.map(restoredFindingOf), state, history };
    return pairMatches(b.impl_workplace_kind, b.impl_worktree_path) ? states : { ...states, impl_workplace_kind: null, impl_worktree_path: null };
  });
export type TaskBackup = z.infer<typeof taskBackupSchema>;

/** 控えに書くレビューと GitHub の紐づけ（どれも DB の中身のまま） */
export interface BackupReviews {
  reviews: readonly TaskReview[];
  viewpoints: readonly TaskReviewViewpoint[];
  findings: readonly TaskReviewFinding[];
  githubLinks: readonly TaskGitHubLink[];
}

/** 控えの中身（いまの DB の中身から作る。リストは作った順、ステップは並びのまま全部、レビューの記録と観点と指摘も書く） */
export const taskBackupOf = (
  t: TaskRow,
  lists: readonly TaskStepList[],
  steps: readonly TaskStep[],
  refs: readonly TaskRef[],
  history: TaskBackup["history"],
  { reviews, viewpoints, findings, githubLinks }: BackupReviews = { reviews: [], viewpoints: [], findings: [], githubLinks: [] },
): TaskBackup => ({
  kind: "kickoff-task",
  version: 1,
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
