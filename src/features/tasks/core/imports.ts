// 取り込み待ちのフォルダを取り込む（人が一覧の［控えから戻す］［取り込む］［まとめて取り込む］を押したときだけ。AI もシェルで控えを書けるので、自動では取り込まない）。
// 控えがあれば控えのとおりに、なければ名前の頭の印の状態（なければ検討中）で DB に入れ、印はフォルダと中の同じ名前のファイルの名前から外す。
// 名前が番号で始まるチャットはつないで、名前から番号と印を外す
import { formatTaskNumber, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { Project } from "@shared/projects/types";
import { importStateOf, numberedChatTitle, unmarkedFolderName } from "@shared/tasks/importing";
import { stripTaskMark, taskNameOf } from "@shared/tasks/names";
import type { PendingChat, TaskImportResult } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import type { Log } from "@/foundation/core/kernel";
import { readTaskBackup, type TaskBackup } from "./backup";
import type { TaskChats } from "./chats";
import { deriveLegacyReviews } from "./db/reviewLegacy";
import { moveTaskFolder } from "./folderRename";
import type { ImportChats } from "./pending";
import type { TaskNotes, TaskService } from "./service";

export interface TaskImportDeps {
  service: TaskService;
  notes: TaskNotes;
  clock: Pick<Clock, "iso">;
  log: Log;
  chats: Pick<TaskChats, "link" | "linkOf" | "changed">;
  importChats: ImportChats;
  chatOf(chatId: number): Chat | undefined;
  /** チャットの名前を変える（chat の店。知らせ chat も出る） */
  renameChat(chatId: number, title: string): void;
}

export type TaskImports = ReturnType<typeof createTaskImports>;

/** 印から取り込むとき、ステップを確定したことにする状態（【仕様済】= 実行待ち・【済】= 完了。1 件の画面の「実行する」などが使えるように） */
const CONFIRMED_ON_IMPORT: ReadonlySet<TaskState> = new Set(["ready", "running", "review_waiting", "reviewing", "confirming", "done"]);

export function createTaskImports(d: TaskImportDeps) {
  const s = d.service;

  /**
   * 1 つ取り込む（印を外してから DB に入れる。印を外せなければ取り込まず、印を残す = 状態が分かるまま）。取り込んだタスクの ID。
   * known = 置き場を読み直したとき（sync）に読んだ控え（ないものは null。読んでいなければ undefined で、ここで読む）
   */
  const importOne = async (project: Project, folder: string, number: number, known: TaskBackup | null | undefined): Promise<number> => {
    const backup = known === undefined ? await readTaskBackup(s.folderPathOf(project, folder)) : known;
    const name = taskNameOf(folder);
    const { name: unmarked, mark } = stripTaskMark(name);
    const state = importStateOf({ mark, backup });
    const target = unmarkedFolderName(folder);
    if (target !== folder) await moveTaskFolder(d.notes, project, { dir: s.folderPathOf(project, folder), from: folder, to: target, fromName: name, toName: unmarked });
    const row = s.tasks.insert(
      backup
        ? {
            project_id: project.id,
            number,
            folder: target,
            state,
            cancel_reason: backup.cancel_reason,
            steps_confirmed_at: backup.steps_confirmed_at,
            round: backup.round,
            needs_re_review: backup.needs_re_review,
            impl_workplace_kind: backup.impl_workplace_kind,
            impl_worktree_path: backup.impl_worktree_path,
            state_changed_at: backup.state_changed_at,
          }
        : { project_id: project.id, number, folder: target, state, steps_confirmed_at: CONFIRMED_ON_IMPORT.has(state) ? d.clock.iso() : null },
    );
    if (backup) {
      s.tasks.steps.restore(row.id, backup.steps);
      s.tasks.refs.restore(row.id, backup.refs);
      s.records.events.restore(row.id, backup.history);
      // 旧控え（reviews がない）だけ history から完了回数を引き継ぐ。新控えは reviews をそのまま戻し、history と二重に数えない
      const reviews =
        backup.reviews === undefined ? deriveLegacyReviews(backup.history, backup.round, state, backup.state_changed_at) : backup.reviews;
      s.reviews.restore(row.id, reviews, backup.findings);
      s.githubLinks.restore(row.id, backup.github_links);
      if (state === "reviewing" && !s.reviews.activeReview(row.id)) s.reviews.startOrResumeReview(row.id, backup.round);
    } else if (state === "reviewing") {
      s.reviews.startOrResumeReview(row.id, 1);
    }
    s.records.events.add(row.id, "user", { kind: "imported", from_backup: backup !== null });
    return row.id;
  };

  /** 名前が番号で始まるチャットをつなぎ、名前から番号と印を外す（いまほかのタスクにつながっていれば何もしない。名前はつなげるときだけ変える） */
  const linkChat = (project: Project, number: number, taskId: number, given: PendingChat): void => {
    const chat = d.chatOf(given.id);
    if (!chat || chat.project_id !== project.id) return;
    const now = d.chats.linkOf(chat);
    if (now && now.task.id !== taskId) return;
    const title = numberedChatTitle(chat.title)?.title ?? null;
    try {
      // 記録に残る名前が、番号と印を外した名前になるよう、名前を先に変える
      if (title !== null && title !== chat.title) d.renameChat(chat.id, title);
      d.chats.link(project, number, chat.id, "user", false);
    } catch (err) {
      d.log.warn("取り込んだタスクにチャットをつなげませんでした", err);
    }
  };

  return {
    /**
     * 取り込む（書いた順に 1 つずつ。取り込めないもの（もうない・同じ番号のタスクがある・印を外せない）は理由を返して、ほかを続ける）。
     * 番号を付ける操作と重ならないよう、まとめて 1 つずつ流す。印を外して動かすフォルダの noteMoved は行を覚え直すだけにし（selfMoves）、
     * 一覧の知らせは終わりに 1 回だけ出す
     */
    run(project: Project, folders: readonly string[]): Promise<TaskImportResult> {
      return s.serial(project.id, async () => {
        const { resolution, backups } = await s.sync(project);
        const pending = new Map(resolution.pending.map((p) => [p.folder, p]));
        const wanted = [...new Set(folders)];
        const chats = d.importChats(project, new Set(wanted.flatMap((f) => (pending.get(f)?.duplicate === false ? [pending.get(f)!.number] : []))));
        const result: TaskImportResult = { imported: [], failed: [] };
        const ids: number[] = [];
        return s.selfMoves.run(project, async (move) => {
          for (const folder of wanted) {
            const p = pending.get(folder);
            if (!p) {
              result.failed.push({ folder, error: "取り込み待ちのフォルダが見つかりません" });
              continue;
            }
            if (p.duplicate || s.tasks.get(project.id, p.number)) {
              result.failed.push({ folder, error: `同じ番号（${formatTaskNumber(p.number)}）のタスクがあるので取り込めません` });
              continue;
            }
            try {
              move.own(folder);
              const id = await importOne(project, folder, p.number, backups.get(folder));
              ids.push(id);
              result.imported.push(p.number);
              for (const chat of chats.get(p.number) ?? []) linkChat(project, p.number, id, chat);
            } catch (err) {
              result.failed.push({ folder, error: errorMessage(err) });
            }
          }
          // 控えはタスクごとに別のファイルなので一緒に書く
          await Promise.all(ids.map((id) => s.backupTask(project, id)));
          if (ids.length > 0) {
            move.owe();
            d.chats.changed(project, ids);
          }
          return result;
        });
      });
    },
  };
}
