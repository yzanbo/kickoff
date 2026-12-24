// 控え（.kickoff-task.json）のいまの形（版 TASK_BACKUP_VERSION）。前の版の控えは backupLegacy.ts が、この形へ読み替える。
// 形を変えたら版を上げ、前の版の読み替えを足す（前の版の Kickoff は、新しい版の控えを「新しすぎる」として読まず、上書きもしない）
import { z } from "zod";
import { TASK_STATES } from "@shared/chat/chatTask";
import { TASK_GITHUB_LINK_KINDS } from "@shared/tasks/githubLinks";
import { STEP_LIST_KINDS } from "@shared/tasks/steps";
import { ACTORS, TASK_REF_KINDS } from "@shared/tasks/types";
import { TASK_WORKPLACE_KINDS } from "@shared/tasks/workplace";
import { findingBackupSchema, pairMatches, restoredFindingOf, reviewBackupSchema } from "./backupReviews";
import { oneGoalPerList, stepListsProblem } from "./backupSteps";
import type { RestoredReview } from "./db/reviewLegacy";
import { partForSide } from "./reviewRoundModel";

/** いまの控えの版（形か、状態などの値の種類を変えたら上げる。1 は版を分ける前の控えで、いろいろな形がある。2 は完了確認の状態がないだけで、形は 3 と同じ。3 はブランチの記録がない。4 は設計の状態がないだけで、形は 5 と同じ。5 は完了待ちがない） */
export const TASK_BACKUP_VERSION = 6;

export const backupActor = z.enum(ACTORS);
export const backupTime = z.string().max(40);

/** 控えの頭（種類と版。版で読み方を選ぶ前に読む。新しすぎる控えの番号も、名前の変わったフォルダを見つけるのに使う） */
export const backupHeadSchema = z.object({
  kind: z.literal("kickoff-task"),
  version: z.number().int().positive(),
  number: z.number().int().positive().optional(),
});

export const githubLinkBackupSchema = z.object({
  host: z.string().min(1),
  repo: z.string().min(1),
  kind: z.enum(TASK_GITHUB_LINK_KINDS),
  number: z.number().int().positive(),
  url: z.string().min(1),
  created_at: backupTime,
});

export const refBackupSchema = z.object({ kind: z.enum(TASK_REF_KINDS), target: z.string().min(1), memo: z.string().nullable() });

/** ブランチの記録（追いかけ先のリモートとブランチの組が DB の制約に合わないものは、追いかけ先だけを未記録として読む） */
const branchBackupSchema = z
  .object({
    name: z.string().min(1),
    tip: z.string().min(1).nullable(),
    remote: z.string().min(1).nullable(),
    remote_branch: z.string().min(1).nullable(),
    remote_repo: z.string().min(1).nullable(),
    recorded_at: backupTime,
  })
  .transform((b) => ((b.remote === null) === (b.remote_branch === null) ? b : { ...b, remote: null, remote_branch: null }));

const stepListBackupSchema = z.object({
  kind: z.enum(STEP_LIST_KINDS),
  number: z.number().int().positive(),
  finding_count: z.number().int().nonnegative().nullable(),
  created_at: backupTime,
  used_at: backupTime,
  confirmed_at: backupTime.nullable(),
});

const stepBackupSchema = z.object({
  text: z.string().min(1),
  list: z.number().int().nonnegative(),
  goal: z.boolean(),
  checked_at: backupTime.nullable(),
  checked_by: backupActor.nullable(),
});

/**
 * いまの形の控え。リストの合わない控えは読まない（戻すと DB の制約で止まるため）。種類とパスの組が DB の tasks の制約に合わないものは、
 * 実装した作業場所だけを未記録として読む（ほかは戻す。未記録はチャットから補う）
 */
export const taskBackupSchema = z
  .object({
    kind: z.literal("kickoff-task"),
    version: z.literal(TASK_BACKUP_VERSION),
    number: z.number().int().positive(),
    name: z.string(),
    state: z.enum(TASK_STATES),
    state_changed_at: backupTime,
    cancel_reason: z.string().nullable(),
    impl_workplace_kind: z.enum(TASK_WORKPLACE_KINDS).nullable(),
    impl_worktree_path: z.string().min(1).nullable(),
    step_lists: z.array(stepListBackupSchema),
    steps: z.array(stepBackupSchema),
    reviews: z.array(reviewBackupSchema),
    findings: z.array(findingBackupSchema),
    github_links: z.array(githubLinkBackupSchema),
    branches: z.array(branchBackupSchema),
    refs: z.array(refBackupSchema),
    // 入れられない待ち（自分・重なり・待ち合い）と長い理由は、取り込むときに 1 つずつ見る（待ちのために、タスクごと読めない控えにしない）
    waits: z.array(z.object({ number: z.number().int().positive(), reason: z.string().nullable(), created_at: backupTime })),
    history: z.array(z.object({ from: z.enum(TASK_STATES), to: z.enum(TASK_STATES), reason: z.string().nullable(), actor: backupActor, at: backupTime })),
  })
  .transform(({ reviews, findings, steps, ...b }, ctx) => {
    // いまの形のレビューの記録は、どれも側を持つ（側のないものは版 1 の読み替えの形なので、この版では読まない）
    const sided = reviews.flatMap(({ side, impl_round: _round, ...r }) => (side === undefined ? [] : [{ ...r, side }]));
    const problem = sided.length !== reviews.length ? "側のないレビューの記録があります" : stepListsProblem(b.step_lists, steps);
    if (problem !== null) {
      ctx.addIssue({ code: "custom", message: problem });
      return z.NEVER;
    }
    const restored = sided.map((r): RestoredReview => ({ ...r, viewpoints: r.viewpoints.map((v) => ({ ...v, part: partForSide(r.side, v.part) })) }));
    const read = { ...b, steps: oneGoalPerList(steps), reviews: restored, findings: findings.map(restoredFindingOf) };
    return pairMatches(b.impl_workplace_kind, b.impl_worktree_path) ? read : { ...read, impl_workplace_kind: null, impl_worktree_path: null };
  });

/** 読んだ控え（どの版の控えも、この形に読み替える） */
export type TaskBackup = z.output<typeof taskBackupSchema>;
