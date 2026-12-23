// タスクのチャットが使ったワークツリーのブランチを記録する（どこから呼んでも同じ関数）。記録は片付けの手がかりなので、できなくても呼んだ操作は止めない（投げずにログに残す）
import type { WorkplaceRef } from "@shared/chat/chatEvent";
import { isClosedState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { withTimeout } from "@shared/foundation/time";
import type { Project } from "@shared/projects/types";
import { workdirOf } from "@/features/chat/core/index";
import type { TaskChats } from "@/features/tasks/core/chats";
import type { TaskRow } from "@/features/tasks/core/db/tasks";
import type { TaskService } from "@/features/tasks/core/service";
import type { Log } from "@/foundation/core/kernel";
import { branchIn, readBranch, readDrift, sameRepo } from "./reads";
import { nextRecord, type BranchReading } from "./recordModel";

/** ワークツリーを消す直前の記録を待つ上限（ミリ秒。過ぎたら記録をあきらめて、片付けを進めさせる） */
const REMOVING_WAIT_MS = 3000;

/** 消す直前のワークツリー（worktrees の onBeforeRemove から） */
export interface RemovingWorktree {
  project: Project;
  branch: string;
  /** そのワークツリーを使っているチャット */
  chat_ids: readonly number[];
}

export interface BranchRecorderDeps {
  service: Pick<TaskService, "tasks" | "branches" | "backupTask" | "clock">;
  chats: Pick<TaskChats, "linkOf" | "chatsOf">;
  chatOf(chatId: number): Chat | undefined;
  projectOf(id: number): Project | undefined;
  projects(): Project[];
  log: Log;
}

export type BranchRecorder = ReturnType<typeof createBranchRecorder>;

export function createBranchRecorder(d: BranchRecorderDeps) {
  const s = d.service;
  let stopped = false;
  const quietly = (work: () => Promise<void>): Promise<void> => work().catch((err: unknown) => d.log.warn("タスクのブランチを記録できませんでした", err));

  /** 読んだ様子を記録する（変わったときだけ書いて、控えも書き直す。Git を待つ間にタスクが消えていたら書かない） */
  const write = async (taskId: number, read: BranchReading): Promise<void> => {
    const task = stopped ? undefined : s.tasks.byId(taskId);
    if (!task) return;
    const next = nextRecord(s.branches.get(taskId, read.name), read, s.clock.iso());
    if (next === null) return;
    s.branches.put(taskId, next);
    const project = d.projectOf(task.project_id);
    if (project) await s.backupTask(project, taskId);
  };
  const record = async (repo: string, taskId: number, branch: string): Promise<void> => write(taskId, await readBranch(repo, branch));

  /** チャットのプロジェクトと、いまつながるタスク（子チャットは親から引き継いだもの。つながっていなければ null） */
  const placeOf = (chatId: number): { chat: Chat; project: Project; taskId: number } | null => {
    const chat = d.chatOf(chatId);
    const project = chat && d.projectOf(chat.project_id);
    const taskId = chat && d.chats.linkOf(chat)?.task.id;
    return chat && project && taskId !== undefined ? { chat, project, taskId } : null;
  };

  /**
   * チャットがいま使っているワークツリーのブランチを、つながるタスクに記録する。cwd = 作業した場所（省けばチャットの作業場所）。
   * タスクと作業場所は呼ばれたその場で決めるので、待たずに呼んだあとすぐにつなぎ替えても、別のタスクに付かない
   */
  const recordChat = (chatId: number, cwd?: string): Promise<void> =>
    quietly(async () => {
      const at = placeOf(chatId);
      if (at === null) return;
      const repo = at.project.repo_path;
      const folder = cwd ?? workdirOf(at.chat, at.project);
      if (folder === repo) return;
      const branch = await branchIn(repo, folder, at.chat.branch);
      if (branch !== null) await record(repo, at.taskId, branch);
    });

  return {
    recordChat,
    /** タスクのチャット全員の分（候補をタスクにした・取り込んだ・ノートがタスクのフォルダに入ったとき） */
    recordTask(project: Project, task: TaskRow): void {
      for (const chat of d.chats.chatsOf(project, task)) if (chat.worktree_path !== null) void recordChat(chat.id);
    },
    /** 人が選んだ実装の作業場所（チャットがまだいなくても） */
    recordWorktree: (project: Project, taskId: number, folder: string): Promise<void> =>
      quietly(async () => {
        if (folder === project.repo_path) return;
        const branch = await branchIn(project.repo_path, folder, null);
        if (branch !== null) await record(project.repo_path, taskId, branch);
      }),
    /**
     * 作業場所を移したあと（移る前と、移った先の両方）。移る前の場所がいまの本体と別のリポジトリか、読めなければ、移る前の分は記録しない:
     * 本体を別のリポジトリに変えたときもここを通り、名前は前のリポジトリ・先はいまのリポジトリの、混ざった行になるため
     */
    recordMoved(chatId: number, from: WorkplaceRef): void {
      void recordChat(chatId);
      void quietly(async () => {
        const at = placeOf(chatId);
        if (at === null || from.project_id !== at.project.id || from.worktree_path === null || !from.branch) return;
        if (await sameRepo(from.dir, at.project.repo_path)) await record(at.project.repo_path, at.taskId, from.branch);
      });
    },
    /**
     * ワークツリーを消す直前（消すと追いかけ先の設定も消えるので、ここだけは待ってから消す）。使っているチャットのタスクと、同じリポジトリで同じ名前の記録があるタスク。
     * 後のほうは続きの作業のときだけ書き替える（昔のタスクが同じ名前のブランチを使っていたら、その記録を別の作業の先にしない）
     */
    recordRemoving: (e: RemovingWorktree): Promise<void> =>
      quietly(async () => {
        const repo = e.project.repo_path;
        const users = new Set(e.chat_ids.flatMap((id) => placeOf(id)?.taskId ?? []));
        const work = async (): Promise<void> => {
          const read = await readBranch(repo, e.branch);
          for (const taskId of users) await write(taskId, read);
          for (const { task_id, tip } of s.branches.named(e.branch)) {
            const task = users.has(task_id) ? undefined : s.tasks.byId(task_id);
            const owner = task && d.projectOf(task.project_id);
            if (!owner || (owner.id !== e.project.id && !(await sameRepo(owner.repo_path, repo)))) continue;
            const drift = await readDrift(repo, tip, read.tip);
            if (drift === "same" || drift === "added") await write(task_id, read);
          }
        };
        await withTimeout(work(), REMOVING_WAIT_MS, "ブランチの記録に時間がかかっています");
      }),
    /** 起動したとき: まだ記録のない分を拾う（この記録を始める前からワークツリーにいるチャットと、つないだ直後に終わった分）。1 つずつ順に */
    catchUp: (): Promise<void> =>
      quietly(async () => {
        for (const project of d.projects()) {
          for (const task of s.tasks.list(project.id)) {
            if (stopped) return;
            if (isClosedState(task.state)) continue;
            for (const chat of d.chats.chatsOf(project, task)) {
              const recorded = chat.branch !== null && s.branches.get(task.id, chat.branch) !== undefined;
              if (chat.worktree_path !== null && !recorded) await recordChat(chat.id);
            }
          }
        }
      }),
    /** 終わるとき（DB を閉じたあとに書かない） */
    stop: (): void => void (stopped = true),
  };
}
