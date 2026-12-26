// タスクの本文の形（zod）。取り決め（@shared/tasks/contract.ts）の本文と同じ形かは implement が型で確かめる
import { z } from "zod";
import { EFFORT_LEVELS, PROVIDER_IDS, WORKFLOW_SIZES } from "@shared/settings/types";
import { TASK_STATES } from "@shared/chat/chatTask";
import { TASK_BRANCH_PREFIXES, type TaskBranchSettings } from "@shared/tasks/branches";
import { TASK_PROMPT_KINDS } from "@shared/tasks/prompts";
import { FINDING_STATUSES, REVIEW_PARTS, REVIEW_SIDES } from "@shared/tasks/reviews";
import { CANDIDATE_STATES, TASK_MOVE_VIAS, TASK_NAME_MAX, TASK_REF_KINDS, TASK_REF_TARGET_MAX, TASK_TEXT_MAX, type TaskChatOptionsPatch } from "@shared/tasks/types";
import { START_PLACES, type TaskStartDraft } from "@shared/tasks/startDraft";
import { TASK_WORKPLACE_KINDS } from "@shared/tasks/workplace";
import { branchName, folderPath, repoPath } from "@/foundation/core/http/zodParts";
import { worktreeBaseSchema } from "@/foundation/core/workplace/bases";
import { messageText, reserveMoveSchema } from "@/features/chat/core/index";

/** 名前・タイトル（ファイル名に使えない文字はコアが置き換える） */
const name = z.string().max(TASK_NAME_MAX);
/** ステップの文・取消の理由・メモ */
const text = z.string().max(TASK_TEXT_MAX);
const reason = z.string().max(TASK_TEXT_MAX);

/** 実装の作業場所（ワークツリーならそのフォルダ、本体なら null） */
export const implWorkplaceSchema = z
  .object({ kind: z.enum(TASK_WORKPLACE_KINDS), worktree_path: folderPath.nullable() })
  .refine((w) => (w.kind === "worktree") === (w.worktree_path !== null), "作業場所の指定が正しくありません");

/** タスクの置き場のフォルダが消えていても、新しく作る */
const createFolder = z.boolean().optional();
export const newTaskSchema = z.union([z.object({ name, create_folder: createFolder }).strict(), z.object({ from_candidate: repoPath, create_folder: createFolder }).strict()]);
export const taskPatchSchema = z.object({
  state: z.enum(TASK_STATES).optional(),
  via: z.enum(TASK_MOVE_VIAS).optional(),
  cancel_reason: reason.optional(),
  name: name.optional(),
  impl_workplace: implWorkplaceSchema.optional(),
});
export const newFindingSchema = z.object({
  title: z.string().min(1).max(TASK_NAME_MAX),
  body: text.optional(),
  evidence: z.string().max(TASK_REF_TARGET_MAX).nullable().optional(),
  part: z.enum(REVIEW_PARTS).optional(),
  side: z.enum(REVIEW_SIDES).optional(),
});
const findingAnswerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("option"), option: z.number().int().nonnegative() }),
  z.object({ kind: z.literal("other"), text: text.min(1) }),
  z.object({ kind: z.literal("skip") }),
]);
export const findingPatchSchema = z.object({
  status: z.enum(FINDING_STATUSES).optional(),
  note: text.nullable().optional(),
  selected_for_fix: z.boolean().optional(),
  needs_human: z.boolean().optional(),
  answer: findingAnswerSchema.optional(),
});
export const findingSelectionSchema = z.object({ selected: z.boolean() });
export const newGitHubLinkSchema = z.object({ url: z.string().max(TASK_REF_TARGET_MAX) });
export const newStepSchema = z.object({
  text,
  after: z.number().int().positive().nullable().optional(),
  list_id: z.number().int().positive().optional(),
  goal: z.boolean().optional(),
  list_kind: z.literal("impl").optional(),
});
export const stepPatchSchema = z.object({ text: text.optional(), checked: z.boolean().optional(), goal: z.literal(true).optional() });
export const newViewpointSchema = z.object({ text, part: z.enum(REVIEW_PARTS).optional(), after: z.number().int().positive().nullable().optional() });
export const viewpointPatchSchema = z.object({ text: text.optional(), checked: z.boolean().optional() });
export const newRefSchema = z.object({ kind: z.enum(TASK_REF_KINDS), target: z.string().min(1).max(TASK_REF_TARGET_MAX), memo: text.nullable().optional() });
export const refPatchSchema = z.object({ memo: text.nullable() });
export const newCandidateSchema = z.object({ title: name, heading: repoPath.nullable().optional(), content: z.string().max(1_000_000).optional(), numbered: z.boolean().optional(), create_folder: createFolder });
export const candidateMoveSchema = z.object({ path: repoPath, title: name });
export const newCandidateFolderSchema = z.object({ heading: repoPath, numbered: z.boolean().optional(), create_folder: createFolder });
export const candidateFolderRenameSchema = z.object({ heading: repoPath, name });
export const candidatePatchSchema = z.object({ path: repoPath, state: z.enum(CANDIDATE_STATES), cancel_reason: reason.optional() });
export const proposalAnswerSchema = z.object({ cancel_reason: reason.optional() });
/** 取り込むフォルダの名前（タスクの置き場の中の名前。あるかはコアが確かめる） */
export const taskImportSchema = z.object({ folders: z.array(z.string().min(1).max(1000)).min(1).max(10_000) });
export const linkChatSchema = z.object({ chat_id: z.number().int().positive(), relink: z.boolean().optional() });
/** 頼み方（null・空は既定に戻す） */
export const taskPromptSchema = z.object({ text: text.nullable() });
/** ブランチ名接頭辞の選択値（8 候補または「なし」= null） */
const taskBranchPrefixChoiceSchema = z.enum(TASK_BRANCH_PREFIXES).nullable();

/** プロジェクトごとのタスク用ブランチ名接頭辞の固定設定 */
export const taskBranchSettingsSchema = z.object({
  default_prefix: taskBranchPrefixChoiceSchema,
  ai_can_edit_prefix: z.boolean(),
}) satisfies z.ZodType<TaskBranchSettings>;

/** ブランチの名前の案を聞く入力 */
export const taskBranchNameSchema = z.object({
  provider: z.enum(PROVIDER_IDS),
  model: z.string().max(100).nullable().optional(),
  effort: z.enum(EFFORT_LEVELS).nullable().optional(),
  prefix: taskBranchPrefixChoiceSchema.optional(),
  ai_can_edit_prefix: z.boolean().optional(),
  instruction: z.string().max(1000).optional(),
});

/** タスク詳細のチャット開始・送信で渡すオプション（権限モードは含めない） */
export const taskChatOptionsSchema = z
  .object({
    model: z.string().max(100).nullable(),
    effort: z.enum(EFFORT_LEVELS).nullable(),
    fast_mode: z.boolean(),
    ultracode: z.boolean(),
    workflow_size: z.enum(WORKFLOW_SIZES).nullable(),
  })
  .partial()
  .default({}) satisfies z.ZodType<TaskChatOptionsPatch>;

/** ポップオーバーで選んだ内容（予約を取りやめたら戻すために預かるだけで、コアは中身で動きを変えない） */
const startDraftSchema = z.object({
  text: messageText.nullable(),
  stop: z.boolean(),
  target: z.union([z.number().int().positive(), z.literal("new")]).nullable(),
  place: z.enum(START_PLACES).nullable(),
  branch: z.object({ prefix: taskBranchPrefixChoiceSchema, suffix: z.string().max(TASK_REF_TARGET_MAX) }).nullable(),
  base: z.string().max(TASK_REF_TARGET_MAX).nullable(),
  carry: z.boolean(),
  provider: z.enum(PROVIDER_IDS).nullable(),
  options: taskChatOptionsSchema.removeDefault().nullable(),
}) satisfies z.ZodType<TaskStartDraft>;

/** 新しいチャットで頼む文（チャットに送る文と同じ上限。空は断る）と、作るワークツリーのブランチか、いまあるワークツリーのフォルダ（両方は断る） */
export const newTaskChatSchema = z
  .object({
    text: messageText.min(1, "頼む文を書いてください"),
    kind: z.enum(TASK_PROMPT_KINDS),
    new_worktree_branch: branchName.optional(),
    new_worktree_base: worktreeBaseSchema.nullable().optional(),
    worktree_path: folderPath.optional(),
    provider: z.enum(PROVIDER_IDS).optional(),
    options: taskChatOptionsSchema.optional(),
    draft: startDraftSchema.optional(),
  })
  .refine((b) => b.new_worktree_branch === undefined || b.worktree_path === undefined, "新しいワークツリーといまあるワークツリーは一緒に選べません");

/** いまあるチャットに頼むボタンで頼む入力（確認の状態から直すボタンの修正を始める fix-chat と、ほかのボタンの start-chat で同じ形） */
export const taskChatAskSchema = z.object({
  chat_id: z.number().int().positive(),
  text: messageText.min(1, "頼む文を書いてください"),
  kind: z.enum(TASK_PROMPT_KINDS),
  options: taskChatOptionsSchema.optional(),
  move: reserveMoveSchema.optional(),
  draft: startDraftSchema.optional(),
});

/** 既存チャットへレビュー依頼を送る入力 */
export const reviewTaskChatSchema = z.object({
  chat_id: z.number().int().positive(),
  text: messageText.min(1, "頼む文を書いてください"),
  options: taskChatOptionsSchema.optional(),
});
