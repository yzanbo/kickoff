// 前の版の控えを、いまの形（backupSchema.ts の TaskBackup）へ読み替える（版 2・3 は、ブランチの記録がないだけなので空を足す。版 4 は、設計の状態がないだけ。どの版にも、完了待ちはないので空を足す）。古い形の読み替えは、控えではここ 1 か所だけ。
// 版 1 には、前の 9 個の状態・回ごとのステップとレビューの観点・側のないレビューの記録の控えと、いまの形で版 1 と書いた控えが混ざる。
// 読み替えの決まりは DB の移行（v25 のリスト・v26 のレビューの側・v29 の状態）と同じ（レビューの記録のない回の観点も、記録を足して残す）
import { z } from "zod";
import { TASK_STATES } from "@shared/chat/chatTask";
import { historyFromLegacy, LEGACY_TASK_STATES, taskStateFromLegacy } from "@shared/tasks/legacyStates";
import { STEP_LIST_KINDS } from "@shared/tasks/steps";
import { TASK_WORKPLACE_KINDS } from "@shared/tasks/workplace";
import { findingBackupSchema, pairMatches, restoredFindingOf, reviewBackupSchema } from "./backupReviews";
import { backupActor, backupTime, githubLinkBackupSchema, refBackupSchema, TASK_BACKUP_VERSION, taskBackupSchema, type TaskBackup } from "./backupSchema";
import { listsFromRounds, oneGoalPerList, stepListsProblem, type BackupStep } from "./backupSteps";
import { deriveLegacyReviews, reviewsFromRounds, type LegacyReview, type RestoredReview } from "./db/reviewLegacy";
import type { TaskBranchRecord } from "./db/taskBranches";
import { partForSide } from "./reviewRoundModel";

/** 状態（いまの状態と、前の Kickoff が書いた古い状態。古い状態は読むときにいまの状態へ割り当てる。legacyStates.ts） */
const stateSchema = z.enum([...TASK_STATES, ...LEGACY_TASK_STATES]);

const stepListBackupSchema = z
  .object({
    kind: z.enum(STEP_LIST_KINDS),
    number: z.number().int().positive(),
    finding_count: z.number().int().nonnegative().nullable().default(null),
    created_at: backupTime,
    used_at: backupTime.optional(),
    confirmed_at: backupTime.nullable().default(null),
  })
  // いまのリストにした時刻のない控えは、作ったときにいまのリストにしたとみなす（同じ時刻なら後に作ったものが、いまのリスト）
  .transform(({ used_at, ...l }) => ({ ...l, used_at: used_at ?? l.created_at }));

/** 版 1 の控え（読み替えたあとは、いまの形） */
const legacyTaskBackupSchema = z
  .object({
    kind: z.literal("kickoff-task"),
    version: z.literal(1),
    number: z.number().int().positive(),
    name: z.string(),
    state: stateSchema,
    state_changed_at: backupTime,
    cancel_reason: z.string().nullable(),
    // リストを持つ前の控えの、いまの回の実行のリストを確定した時刻（読み替えにだけ使う）
    steps_confirmed_at: backupTime.nullable().optional(),
    // 回を持っていた控えの、いまの回（回を持つ前の控えは、全部が 1 回目。DB の移行と同じ読み方。読み替えにだけ使う）
    round: z.number().int().positive().default(1),
    // 古い控えの「レビュー指摘を直したあとの再レビュー待ち」の印（いまは実装後レビュー修正済みの状態で表すので、状態へ写して捨てる）
    needs_re_review: z.boolean().default(false),
    impl_workplace_kind: z.enum(TASK_WORKPLACE_KINDS).nullable().default(null),
    impl_worktree_path: z.string().min(1).nullable().default(null),
    // リストを持つ前の控えにはないので、回から作る（backupSteps.ts の listsFromRounds）
    step_lists: z.array(stepListBackupSchema).optional(),
    steps: z.array(
      z.object({
        text: z.string().min(1),
        // 回を持っていた控えの回と種類（review = 回ごとのレビューの観点。レビューの記録へ移す）
        round: z.number().int().positive().default(1),
        kind: z.enum(["run", "review"]).default("run"),
        // 入っているリスト（step_lists の何番目か）と完了条件の印
        list: z.number().int().nonnegative().nullable().default(null),
        goal: z.boolean().default(false),
        checked_at: backupTime.nullable(),
        checked_by: backupActor.nullable(),
      }),
    ),
    // レビューの記録を持つ前の控えにはない（history から完了した回を引き継ぐ。記録のある控えと二重に数えない）
    reviews: z.array(reviewBackupSchema).optional(),
    findings: z.array(findingBackupSchema).default([]),
    github_links: z.array(githubLinkBackupSchema).default([]),
    refs: z.array(refBackupSchema),
    history: z.array(z.object({ from: stateSchema, to: stateSchema, reason: z.string().nullable(), actor: backupActor, at: backupTime })),
  })
  // 古い状態はいまの状態へ割り当てる。リストを持つ前の控えは回からリストを作り、リストの合わない控えは読まない（戻すと DB の制約で止まるため）。
  // 側を持つ前の控えのレビューの記録と回ごとの観点は、移行と同じ決まりで側を持つ記録へ移す（記録が空の配列でも、観点のある回には記録を足す）
  .transform(({ needs_re_review, steps_confirmed_at, step_lists, round, steps, reviews, findings, version: _version, ...b }, ctx): TaskBackup | typeof z.NEVER => {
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
    // 側を持つ記録だけの控え（いまの形で版 1 と書いたもの）は、そのまま読む。空の配列は、観点の回に記録を足す読み替えへ回す（移行 v26 と同じ）
    const sided = reviews?.flatMap(({ side, impl_round: _round, ...r }) => (side === undefined ? [] : [{ ...r, side }])) ?? [];
    const restored: RestoredReview[] =
      reviews === undefined
        ? reviewsFromRounds(deriveLegacyReviews(history, round, state, b.state_changed_at), points, legacy)
        : reviews.length > 0 && sided.length === reviews.length
          ? sided.map((r) => ({ ...r, viewpoints: r.viewpoints.map((v) => ({ ...v, part: partForSide(r.side, v.part) })) }))
          : reviewsFromRounds(reviews.map(({ side: _side, viewpoints: _viewpoints, ...r }): LegacyReview => r), points, legacy);
    const read: TaskBackup = { ...b, version: TASK_BACKUP_VERSION, branches: [], waits: [], ...listed, reviews: restored, findings: findings.map(restoredFindingOf), state, history };
    return pairMatches(b.impl_workplace_kind, b.impl_worktree_path) ? read : { ...read, impl_workplace_kind: null, impl_worktree_path: null };
  });

/** 完了待ちを持つ前の控えに足す、空の待ち */
const NO_WAITS: TaskBackup["waits"] = [];

/** 版 2（完了確認の状態がない）と版 3 の控え。どちらもブランチの記録がないだけなので、空として読む */
const withoutBranchesSchema = z
  .looseObject({ version: z.literal([2, 3]) })
  .transform((b) => ({ ...b, version: TASK_BACKUP_VERSION, branches: [] as TaskBranchRecord[], waits: NO_WAITS }))
  .pipe(taskBackupSchema);

/** 版 4（設計の状態がない）と版 5 の控え。どちらも完了待ちがないだけなので、待ちなしとして読む */
const withoutWaitsSchema = z
  .looseObject({ version: z.literal([4, 5]) })
  .transform((b) => ({ ...b, version: TASK_BACKUP_VERSION, waits: NO_WAITS }))
  .pipe(taskBackupSchema);

/** 前の版の控え（どれも版の数字が合うものだけを読む） */
export const olderTaskBackupSchema = z.union([legacyTaskBackupSchema, withoutBranchesSchema, withoutWaitsSchema]);
