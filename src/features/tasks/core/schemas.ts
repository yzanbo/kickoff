// タスクの本文の形（zod）。取り決め（@shared/tasks/contract.ts）の本文と同じ形かは implement が型で確かめる
import { z } from "zod";
import { TASK_STATES } from "@shared/chat/chatTask";
import { INBOX_STATES, TASK_REF_KINDS } from "@shared/tasks/types";
import { repoPath } from "@/foundation/core/http/zodParts";

/** 名前・タイトル（ファイル名に使えない文字はコアが置き換える） */
const name = z.string().max(200);
/** ステップの文・取消の理由・メモ */
const text = z.string().max(4000);
const reason = z.string().max(4000);

export const newTaskSchema = z.union([z.object({ name }).strict(), z.object({ from_inbox: repoPath }).strict()]);
export const taskPatchSchema = z.object({ state: z.enum(TASK_STATES).optional(), cancel_reason: reason.optional(), name: name.optional() });
export const newStepSchema = z.object({ text, after: z.number().int().positive().nullable().optional() });
export const stepPatchSchema = z.object({ text: text.optional(), checked: z.boolean().optional() });
export const newRefSchema = z.object({ kind: z.enum(TASK_REF_KINDS), target: z.string().min(1).max(2000), memo: text.nullable().optional() });
export const refPatchSchema = z.object({ memo: text.nullable() });
export const newInboxSchema = z.object({ title: name, heading: repoPath.nullable().optional(), content: z.string().max(1_000_000).optional() });
export const inboxPatchSchema = z.object({ path: repoPath, state: z.enum(INBOX_STATES), cancel_reason: reason.optional() });
export const proposalAnswerSchema = z.object({ cancel_reason: reason.optional(), archive_chats: z.boolean().optional() });
