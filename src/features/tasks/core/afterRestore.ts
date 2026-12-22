// DB を控えに戻したあとの、タスクの直し。タスクのフォルダの控え（.kickoff-task.json）は DB より新しいことがあり、次の読み直しで DB の中身に
// 書き直されて消えるので、その前に別の名前で写しておく（名前は替えない: フォルダの名前が変わったタスクを、控えの番号で見つけ直すため）
import fs from "node:fs/promises";
import path from "node:path";
import { CANDIDATE_BACKUP_FILE, TASK_BACKUP_FILE } from "@shared/tasks/names";
import type { Project } from "@shared/projects/types";
import type { RestoreContext, RestoreLeftover } from "@/foundation/core/feature";
import { isDirectory } from "@/foundation/core/system/paths";
import { scanTaskRoot } from "./folders";
import type { TaskService } from "./service";

/** 写した控えの名前（「.」で始まるので、ノートの一覧にもタスクの画面にも出ない） */
const keptName = (file: string, id: string): string => file.replace(/\.json$/, `.before-restore-${id}.json`);

/** 控えの日時より新しい dir/file を別の名前で写す。写した（前に写してあった）なら true */
async function keepNewer(dir: string, file: string, ctx: RestoreContext): Promise<boolean> {
  const from = path.join(dir, file);
  const to = path.join(dir, keptName(file, ctx.id));
  if (await fs.stat(to).then(() => true, () => false)) return true;
  const st = await fs.stat(from).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return null;
    throw e;
  });
  if (!st || st.mtimeMs <= ctx.backupAt) return false;
  // 途中で落ちた書きかけを、次の起動で「写してある」と取り違えないよう、写し終えてから名前を付ける
  const writing = `${to}.tmp`;
  await fs.copyFile(from, writing);
  await fs.rename(writing, to);
  return true;
}

/**
 * プロジェクトごとに、控えのあとに書いたタスクとタスク候補の控えを写す。projects にはゴミ箱のプロジェクトも渡す（戻したときに読み直すため）。
 * 写せないものがあっても残りは写し、最後に投げる（次の起動でもう一度）
 */
export async function keepTaskBackups(
  service: Pick<TaskService, "tasks" | "rootOf" | "folderPathOf" | "candidateDirOf">,
  projects: readonly Project[],
  ctx: RestoreContext,
): Promise<RestoreLeftover[]> {
  const left: RestoreLeftover[] = [];
  const failures: unknown[] = [];
  for (const project of projects) {
    const root = service.rootOf(project);
    const scan = await scanTaskRoot(root);
    if (!scan.exists) {
      // タスクがあるのに置き場を読めない（つながっていないディスクなど）。あとでつながると、新しい控えが書き直される
      if (service.tasks.list(project.id).length > 0)
        left.push({ text: `「${project.name}」のタスクのフォルダを読めなかったので、控えを取ったあとの記録を確かめていません。`, path: null });
      continue;
    }
    const targets = scan.folders.map((f): [dir: string, file: string] => [service.folderPathOf(project, f.name), TASK_BACKUP_FILE]);
    if (await isDirectory(service.candidateDirOf(project))) targets.push([service.candidateDirOf(project), CANDIDATE_BACKUP_FILE]);
    let kept = 0;
    for (const [dir, file] of targets) if (await keepNewer(dir, file, ctx).catch((e: unknown) => (failures.push(e), false))) kept++;
    if (kept > 0)
      left.push({ text: `「${project.name}」のタスクの、控えを取ったあとの記録 ${kept} 件を、同じフォルダに別の名前（.before-restore-${ctx.id} の付いた隠しファイル）で残しました。`, path: root });
  }
  if (failures.length > 0) throw failures[0];
  return left;
}
