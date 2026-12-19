// 取り込み待ち（タスクの置き場にあるのに DB にない、番号付きのフォルダ）の一覧の中身: 控え・名前の頭の印・取り込むときにつなぐチャット
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { numberedChatTitle } from "@shared/tasks/importing";
import { stripTaskMark, taskNameOf } from "@shared/tasks/names";
import { isOpenReview, reviewingSideOf } from "@shared/tasks/reviews";
import { countSteps, currentStepList, progressCountsList, progressKindOf } from "@shared/tasks/steps";
import type { PendingChat, PendingFolder } from "@shared/tasks/types";
import { readTaskBackup, type TaskBackupRead } from "./backup";
import type { TaskBackup } from "./backupSchema";
import type { FolderResolution } from "./folders";

/**
 * 控えの進み（一覧の 1 行と同じ決まり（progressKindOf）で、いまのリスト（最後に使い始めたもの）の行か、レビュー中ならその側のまだ終えていないレビューの観点。
 * 出さない状態と、修正の記録を控えに持たない仕様レビュー修正中は数えない）
 */
const backupProgress = (b: TaskBackup): { checked: number; total: number } => {
  switch (progressKindOf(b.state)) {
    case "viewpoints": {
      const side = reviewingSideOf(b.state);
      return countSteps(b.reviews.find((r) => r.side === side && isOpenReview(r.status))?.viewpoints ?? []);
    }
    case "list": {
      // 控えのリストは作った順なので、何番目かを ID の代わりにする（同じ時刻なら後に作ったものを選ぶ）。種類が状態の作業と違えば数えない（progressCountsList）
      const current = currentStepList(b.step_lists.map((l, i) => ({ id: i, used_at: l.used_at, kind: l.kind })));
      if (current === null || !progressCountsList(b.state, current.kind)) return { checked: 0, total: 0 };
      return countSteps(b.steps.filter((s) => s.list === current.id));
    }
    default:
      return { checked: 0, total: 0 };
  }
};

/** 番号ごとの、取り込むときにつなぐチャット（index.ts が chat の店とつながりで組む importChatsOf） */
export type ImportChats = (project: Project, numbers: ReadonlySet<number>) => Map<number, PendingChat[]>;

/**
 * 番号ごとの、取り込むときにつなぐチャット: 名前がその番号で始まる親のないチャットで、いまどのタスクにもつながっていないもの（直につないだ・
 * ノートの場所のどちらでも、つながっていれば取らない。子チャットは親と同じタスクになるので、名前が番号で始まっていても取らない）。
 * 名前で絞ってから、当たったものだけつながりを決める
 */
export function importChatsOf(listChats: () => readonly Chat[], numbers: ReadonlySet<number>, taskIdOf: (chat: Chat) => number | null): Map<number, PendingChat[]> {
  const out = new Map<number, PendingChat[]>();
  if (numbers.size === 0) return out;
  for (const chat of [...listChats()].sort((a, b) => a.id - b.id)) {
    const parsed = numberedChatTitle(chat.title);
    if (chat.parent_chat_id !== null || !parsed || !numbers.has(parsed.number) || taskIdOf(chat) !== null) continue;
    out.set(parsed.number, [...(out.get(parsed.number) ?? []), { id: chat.id, title: chat.title, archived: chat.archived_at !== null }]);
  }
  return out;
}

/**
 * 取り込み待ちの一覧（並びは置き場を読んだ順。同じ番号のタスクがあって取り込めないものにはチャットを添えない）。
 * 控えは置き場を読み直したとき（sync）に読んだもの（backups）を使い、読んでいないものだけ一緒に読む
 */
export async function pendingFoldersOf(
  r: { folderPathOf(project: Project, folder: string): string; importChats: ImportChats },
  project: Project,
  pending: FolderResolution["pending"],
  backups: ReadonlyMap<string, TaskBackupRead>,
): Promise<PendingFolder[]> {
  const chats = r.importChats(project, new Set(pending.filter((p) => !p.duplicate).map((p) => p.number)));
  const read = await Promise.all(pending.map((p) => backups.get(p.folder) ?? readTaskBackup(r.folderPathOf(project, p.folder))));
  return pending.map((p, i) => {
    const got = read[i] ?? { kind: "none" };
    const backup = got.kind === "ok" ? got.backup : null;
    const { name, mark } = stripTaskMark(taskNameOf(p.folder));
    const progress = backup ? backupProgress(backup) : null;
    return {
      folder: p.folder,
      number: p.number,
      name,
      mark,
      backup: backup && progress ? { state: backup.state, steps_total: progress.total, steps_checked: progress.checked } : null,
      backup_problem: got.kind === "unreadable" || got.kind === "too_new" ? got.kind : null,
      duplicate: p.duplicate,
      chats: p.duplicate ? [] : (chats.get(p.number) ?? []),
    };
  });
}
