// 控え（DB の管理の情報を、タスクのフォルダの .kickoff-task.json と受け箱の .kickoff-inbox.json に書き出したもの）。
// DB が正で、ふだんは読まない（読むのは、名前の変わったフォルダの番号を知るときと、取り込み待ちを控えから戻すときだけ）。
// 書くときは「.」で始まる別の名前に書いてから置き換える（書きかけを読ませない。ノートの見張りも「.」で始まるものは知らせない）
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { TASK_STATES } from "@shared/chat/chatTask";
import { ACTORS, INBOX_STATES, TASK_REF_KINDS } from "@shared/tasks/types";
import { INBOX_BACKUP_FILE, TASK_BACKUP_FILE } from "@shared/tasks/names";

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
  steps: z.array(z.object({ text: z.string().min(1), checked_at: time.nullable(), checked_by: actor.nullable() })),
  refs: z.array(z.object({ kind: z.enum(TASK_REF_KINDS), target: z.string().min(1), memo: z.string().nullable() })),
  history: z.array(z.object({ from: z.enum(TASK_STATES), to: z.enum(TASK_STATES), reason: z.string().nullable(), actor, at: time })),
});
export type TaskBackup = z.infer<typeof taskBackupSchema>;

/** 受け箱の候補の記録の中身（InboxEventDetail と同じ形） */
const inboxEventDetail = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("added"), path: z.string().min(1) }),
  z.object({ kind: z.literal("moved"), from: z.string().min(1), to: z.string().min(1) }),
]);

const inboxBackupSchema = z.object({
  kind: z.literal("kickoff-inbox"),
  version: z.literal(1),
  items: z.array(z.object({ path: z.string().min(1), state: z.enum(INBOX_STATES), cancel_reason: z.string().nullable(), state_changed_at: time })),
  // 候補の記録（path はいまの受け箱からの相対）。記録を書く前の控えにはないので、なければ空として読む
  events: z.array(z.object({ path: z.string().min(1), actor, at: time, detail: inboxEventDetail })).default([]),
});
export type InboxBackup = z.infer<typeof inboxBackupSchema>;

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
  const stat = await fs.stat(folderPath).catch(() => null);
  if (!stat?.isDirectory()) return;
  await writeJsonReplacing(path.join(folderPath, TASK_BACKUP_FILE), backup);
}

export const readTaskBackup = (folderPath: string): Promise<TaskBackup | null> => readJson(path.join(folderPath, TASK_BACKUP_FILE), taskBackupSchema);

/** 受け箱に控えを書く（受け箱がなければ書かない） */
export async function writeInboxBackup(inboxPath: string, backup: InboxBackup): Promise<void> {
  const stat = await fs.stat(inboxPath).catch(() => null);
  if (!stat?.isDirectory()) return;
  await writeJsonReplacing(path.join(inboxPath, INBOX_BACKUP_FILE), backup);
}


/** 同じものへの書き込みを順に流す（前の書き込みの終わりを待ってから、いまの中身で書く。古い中身があとから書かれないように） */
export function createSerialWriter(onError: (err: unknown) => void) {
  const chains = new Map<string, Promise<void>>();
  return (key: string, write: () => Promise<void>): Promise<void> => {
    const next = (chains.get(key) ?? Promise.resolve()).then(write).catch(onError);
    chains.set(key, next);
    void next.then(() => {
      if (chains.get(key) === next) chains.delete(key);
    });
    return next;
  };
}
