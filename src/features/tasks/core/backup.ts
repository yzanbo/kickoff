// 控え（DB の管理の情報を、タスクのフォルダの .kickoff-task.json とタスク候補の .kickoff-candidate.json に書き出したもの）。
// DB が正で、ふだんは読まない（読むのは、名前の変わったフォルダの番号を知るときと、取り込み待ちを控えから戻すときだけ）。
// 書くときは「.」で始まる別の名前に書いてから置き換える（書きかけを読ませない。ノートの見張りも「.」で始まるものは知らせない）
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { TASK_STATES } from "@shared/chat/chatTask";
import { STEP_KINDS } from "@shared/tasks/steps";
import { ACTORS, CANDIDATE_STATES, TASK_REF_KINDS, type TaskRef, type TaskStep } from "@shared/tasks/types";
import { CANDIDATE_BACKUP_FILE, TASK_BACKUP_FILE, taskNameOf } from "@shared/tasks/names";
import { isDirectory } from "@/foundation/core/system/paths";
import type { TaskRow } from "./db/tasks";

const actor = z.enum(ACTORS);
const time = z.string().max(40);

const taskBackupSchema = z.object({
  kind: z.literal("kickoff-task"),
  version: z.literal(1),
  number: z.number().int().positive(),
  name: z.string(),
  state: z.enum(TASK_STATES),
  state_changed_at: time,
  cancel_reason: z.string().nullable(),
  steps_confirmed_at: time.nullable(),
  // 回とリストを持つ前の控えは、全部が 1 回目の実行のリスト（DB の移行と同じ読み方）
  round: z.number().int().positive().default(1),
  steps: z.array(
    z.object({
      text: z.string().min(1),
      round: z.number().int().positive().default(1),
      kind: z.enum(STEP_KINDS).default("run"),
      checked_at: time.nullable(),
      checked_by: actor.nullable(),
    }),
  ),
  refs: z.array(z.object({ kind: z.enum(TASK_REF_KINDS), target: z.string().min(1), memo: z.string().nullable() })),
  history: z.array(z.object({ from: z.enum(TASK_STATES), to: z.enum(TASK_STATES), reason: z.string().nullable(), actor, at: time })),
});
export type TaskBackup = z.infer<typeof taskBackupSchema>;

/** 控えの中身（いまの DB の中身から作る。ステップは並びのまま全部の回を書く） */
export const taskBackupOf = (t: TaskRow, steps: readonly TaskStep[], refs: readonly TaskRef[], history: TaskBackup["history"]): TaskBackup => ({
  kind: "kickoff-task",
  version: 1,
  number: t.number,
  name: taskNameOf(t.folder),
  state: t.state,
  state_changed_at: t.state_changed_at,
  cancel_reason: t.cancel_reason,
  steps_confirmed_at: t.steps_confirmed_at,
  round: t.round,
  steps: steps.map(({ text, round, kind, checked_at, checked_by }) => ({ text, round, kind, checked_at, checked_by })),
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
