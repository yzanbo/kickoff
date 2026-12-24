// 取り込み待ちのフォルダを取り込む（人が一覧の［控えから戻す］［取り込む］［まとめて取り込む］を押したときだけ。AI もシェルで控えを書けるので、自動では取り込まない）。
// 控えが読めれば控えのとおりに、なければ名前の頭の印の状態（なければ仕様作成）で DB に入れ、印はフォルダと中の同じ名前のファイルの名前から外す。
// 読めない控えは別の名前で残し（取り込んだあとに書き直す控えで消さない）、新しすぎる控えは書き直さないので、そのまま残る。
// DB に入れるのは 1 つのトランザクションで、入れられなければフォルダの名前を戻す（半端なタスクを残さない・印の状態を失わない）。
// 名前が番号で始まるチャットはつないで、名前から番号と印を外す
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { Project } from "@shared/projects/types";
import { importStateOf, numberedChatTitle, unmarkedFolderName } from "@shared/tasks/importing";
import { stripTaskMark, taskNameOf } from "@shared/tasks/names";
import type { DroppedWait, PendingChat, TaskImportResult } from "@shared/tasks/types";
import { tx } from "@/foundation/core/db/tx";
import type { Log } from "@/foundation/core/kernel";
import { keepUnreadableBackup, readTaskBackup, type TaskBackupRead } from "./backup";
import type { TaskChats } from "./chats";
import { moveTaskFolder } from "./folderRename";
import type { TaskBackup } from "./backupSchema";
import type { TaskRow } from "./db/tasks";
import type { ImportChats } from "./pending";
import type { TaskNotes, TaskService } from "./service";
import { splitRestoredWaits } from "./waitModel";

export interface TaskImportDeps {
  service: TaskService;
  notes: TaskNotes;
  log: Log;
  chats: Pick<TaskChats, "link" | "linkOf" | "changed">;
  importChats: ImportChats;
  chatOf(chatId: number): Chat | undefined;
  /** タスクのチャットの作業場所のブランチを記録する（フォルダの中のノートのチャットは、つなぐ操作を通らない） */
  recordBranches(project: Project, task: TaskRow): void;
  /** チャットの名前を変える（chat の店。知らせ chat も出る） */
  renameChat(chatId: number, title: string): void;
}

export type TaskImports = ReturnType<typeof createTaskImports>;

export function createTaskImports(d: TaskImportDeps) {
  const s = d.service;

  /**
   * 控えの完了待ちを戻す（相手がまだ取り込まれていなくても入れる。取り込めば当たる）。入れなかったものは記録に残す
   * （取り込んだあとに控えを書き直すので、残さないと何が落ちたか分からなくなる）
   */
  const restoreWaits = (project: Project, row: TaskRow, waits: TaskBackup["waits"]): DroppedWait[] => {
    const { keep, dropped } = splitRestoredWaits(row.number, waits, s.waits.edges(project.id));
    for (const w of keep) s.waits.add(row.id, w.number, w.reason, w.created_at);
    if (dropped.length > 0) s.records.events.add(row.id, "user", { kind: "waits_dropped", waits: dropped });
    return dropped;
  };

  /**
   * 1 つ取り込む（印を外してから DB に入れる。印を外せなければ取り込まず、印を残す = 状態が分かるまま）。取り込んだタスクの ID・読めない控えを残した名前・入れなかった完了待ち。
   * known = 置き場を読み直したとき（sync）に読んだ控え（読んでいなければ undefined で、ここで読む）。own = 自分で動かすフォルダの名前を預ける（selfMoves）
   */
  const importOne = async (project: Project, folder: string, number: number, known: TaskBackupRead | undefined, own: (folder: string) => void): Promise<{ id: number; kept: string | null; droppedWaits: DroppedWait[] }> => {
    const read = known ?? (await readTaskBackup(s.folderPathOf(project, folder)));
    const backup = read.kind === "ok" ? read.backup : null;
    const kept = read.kind === "unreadable" ? await keepUnreadableBackup(s.folderPathOf(project, folder), s.clock.iso()) : null;
    const name = taskNameOf(folder);
    const { name: unmarked, mark } = stripTaskMark(name);
    const state = importStateOf({ mark, backup });
    const target = unmarkedFolderName(folder);
    if (target !== folder) await moveTaskFolder(d.notes, project, { dir: s.folderPathOf(project, folder), from: folder, to: target, fromName: name, toName: unmarked });
    try {
      const { id, droppedWaits } = tx(
        s.db,
        () => {
          const row = s.tasks.insert(
            backup
              ? {
                  project_id: project.id,
                  number,
                  folder: target,
                  state,
                  cancel_reason: backup.cancel_reason,
                  impl_workplace_kind: backup.impl_workplace_kind,
                  impl_worktree_path: backup.impl_worktree_path,
                  state_changed_at: backup.state_changed_at,
                }
              : { project_id: project.id, number, folder: target, state },
          );
          if (backup) {
            s.steps.restore(row.id, backup.step_lists, backup.steps);
            s.tasks.refs.restore(row.id, backup.refs);
            s.records.events.restore(row.id, backup.history);
            // 古い形の控えは、読むときにいまの形へ読み替えてある（backupLegacy.ts）。回は、AI が実際にレビューを始めたときに始まる
            s.reviews.restore(row.id, state, backup.reviews, backup.findings);
            s.githubLinks.restore(row.id, backup.github_links);
            s.branches.restore(row.id, backup.branches);
          }
          s.records.events.add(row.id, "user", { kind: "imported", from_backup: backup !== null });
          return { id: row.id, droppedWaits: backup ? restoreWaits(project, row, backup.waits) : [] };
        },
        "immediate",
      );
      return { id, kept, droppedWaits };
    } catch (err) {
      // 入れられなかったら、印のあるフォルダの名前に戻す（次に取り込むときも、印の状態が分かるように）。戻せなくても、取り込めなかったわけを返す
      if (target !== folder) {
        own(target);
        await moveTaskFolder(d.notes, project, { dir: s.folderPathOf(project, target), from: target, to: folder, fromName: unmarked, toName: name }).catch((e: unknown) =>
          d.log.warn("取り込めなかったフォルダの名前を戻せませんでした", e),
        );
      }
      throw err;
    }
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
        const result: TaskImportResult = { imported: [], failed: [], kept_backups: [], dropped_waits: [] };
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
              const { id, kept, droppedWaits } = await importOne(project, folder, p.number, backups.get(folder), (f) => move.own(f));
              ids.push(id);
              result.imported.push(p.number);
              if (kept !== null) result.kept_backups.push({ folder: unmarkedFolderName(folder), file: kept });
              result.dropped_waits.push(...droppedWaits.map((w) => ({ number: p.number, ...w })));
              for (const chat of chats.get(p.number) ?? []) linkChat(project, p.number, id, chat);
            } catch (err) {
              result.failed.push({ folder, error: errorMessage(err) });
            }
          }
          // 控えはタスクごとに別のファイルなので一緒に書く
          await Promise.all(ids.map((id) => s.backupTask(project, id)));
          for (const id of ids) {
            const task = s.tasks.byId(id);
            if (task) d.recordBranches(project, task);
          }
          if (ids.length > 0) {
            move.owe();
            d.chats.changed(project, ids);
            s.announceWaiters(project, result.imported);
          }
          return result;
        });
      });
    },
  };
}
