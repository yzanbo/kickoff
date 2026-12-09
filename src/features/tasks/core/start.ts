// 1 件の画面のボタン（調べる・実行する・続ける）で頼む: 頼み方（表 task_prompts。変えていない種類は既定の文）と、新しいチャットで始める。
// いまあるチャットに頼むときは、画面がチャットの送る API で送ってから状態を変える（ここは通らない）
import type { DatabaseSync } from "node:sqlite";
import type { BusEvent } from "@shared/foundation/contract";
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Project } from "@shared/projects/types";
import { COMMON_WORKTREE_CHAT_REFUSAL, isCommonProject } from "@shared/projects/kinds";
import { promptKindOf, taskPromptsOf, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import type { NewTaskChatBody, NewTaskChatResult } from "@shared/tasks/types";
import { Conflict } from "@/foundation/core/errors";
import type { Log } from "@/foundation/core/kernel";
import type { WorkplaceCreator } from "@/foundation/core/workplace/kit";
import type { ChatRunner } from "@/features/chat/core/index";
import type { TaskChats } from "./chats";
import { createTaskPromptStore } from "./db/prompts";
import type { TaskEdits } from "./edits";
import type { TaskService } from "./service";

export interface TaskStartDeps {
  db: DatabaseSync;
  log: Log;
  publish(event: BusEvent): void;
  service: Pick<TaskService, "require" | "detail">;
  chats: Pick<TaskChats, "link">;
  edits: Pick<TaskEdits, "setState">;
  runner: Pick<ChatRunner, "start">;
  /** ワークツリーを作る人（worktrees が登録する。なければ Conflict） */
  creator(): WorkplaceCreator;
}

export type TaskStart = ReturnType<typeof createTaskStart>;

export function createTaskStart(d: TaskStartDeps) {
  const store = createTaskPromptStore(d.db);
  const prompts = (project: Project): TaskPrompt[] => taskPromptsOf(store.saved(project.id));
  return {
    prompts,
    /** 頼み方を変える（前後の空白を除き、空なら既定に戻す）。開いているどのウィンドウの欄・ボタンも入れ替えるよう知らせる */
    setPrompt(project: Project, kind: TaskPromptKind, text: string | null): TaskPrompt[] {
      store.set(project.id, kind, text?.trim() || null);
      const next = prompts(project);
      d.publish({ type: "task_prompts", project_id: project.id, prompts: next });
      return next;
    },
    /**
     * 新しいチャットで頼む。つなぐのは作ったあと・最初の作業の前（beforeRun）にし、最初の作業の文脈からタスクの中身が入るようにする。
     * 実行待ちなら同じところで実行中へ移す（人の移り方。最初の作業の文脈も実行中で書く）
     */
    async newChat(project: Project, number: number, body: NewTaskChatBody): Promise<NewTaskChatResult> {
      const task = d.service.require(project, number);
      if (promptKindOf(task.state) === null) throw new Conflict(`${TASK_STATE_LABELS[task.state]}のタスクには頼めません`);
      if (body.new_worktree_branch && isCommonProject(project)) throw new Conflict(COMMON_WORKTREE_CHAT_REFUSAL);
      // 本体のいまのコミットから作る（作る人が実行環境も整える。作れなければ 400）
      const worktreePath = body.new_worktree_branch
        ? (await d.creator().createWorktree({ projectId: project.id, repoPath: project.repo_path }, body.new_worktree_branch, project.repo_path)).folder
        : undefined;
      const moving: Promise<unknown>[] = [];
      const chat = await d.runner.start({
        projectId: project.id,
        prompt: body.text,
        worktreePath,
        beforeRun: (made) => {
          d.chats.link(project, number, made.id, "user", false);
          // ワークツリーを作っている間に状態が変わっていることがあるので、読み直してから
          if (d.service.require(project, number).state === "ready") moving.push(d.edits.setState(project, number, "running", "user"));
        },
      });
      // 移せなくてもチャットはもう動いているので、断らずに残す（1 件の画面は移す前の状態のまま）
      await Promise.all(moving.map((p) => p.catch((err: unknown) => d.log.warn("タスクを実行中へ移せませんでした", err))));
      return { chat, detail: await d.service.detail(project, number) };
    },
  };
}
