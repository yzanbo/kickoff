// チャットの作業場所を変える機能のコアの入口（ほかの機能はここだけを読む）
import fs from "node:fs";
import type { WorkplaceRef } from "@shared/chat/chatEvent";
import { TRASH_KEEP_MS } from "@shared/trash/types";
import { dropCarryBackups } from "@/foundation/core/workplace/carryBackup";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { AiApi } from "@/features/ai/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { UploadStore } from "@/features/attachments/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { AiWorkplaceDeps } from "./aiWorkplace";
import { createMover, type WorkplaceMover } from "./move";
import type { ProjectMoved } from "./moveChats";
import { reserveMove } from "./reserve";
import { createReservedMover } from "./reserved/mover";
import { readWork } from "./reserved/work";
import { workplaceMoveRoutes } from "./routes";
import type { RunningTerminalsPort } from "./target";
import { workplaceMoveTurnParts, workplaceToolGroup } from "./tools";

export type { RunningTerminalsPort } from "./target";
export type { ProjectMoved } from "./moveChats";

export interface WorkplaceMoveDeps {
  chat: Pick<ChatApi, "store" | "runner" | "moveBases" | "provideReservedMover" | "addTurnContributor" | "sessionTrash" | "chatParam">;
  ai: Pick<AiApi, "providers">;
  /** プロジェクトの本体のフォルダを変えたら、中のチャットの作業場所を移す */
  projects: Pick<ProjectsApi, "afterRepoMove">;
  /** 作業場所を移しても会話を続けられない AI に、新しい会話で渡す会話の記録の長文を置く */
  uploads: UploadStore;
  /** 持っていった変更の控えを、ゴミ箱と同じ日数で片付ける */
  trash: Pick<TrashApi, "addSweepStep">;
}

/** 移す関数は 1 件の move と、ほかのプロジェクトへまとめて移す moveToProject（作業場所が変わる道はすべてこの 2 つ） */
export interface WorkplaceMoveApi extends WorkplaceMover {
  /** 作業場所で動いている内蔵ターミナルを聞く関数を受ける（terminal が createTerminal の中で登録する） */
  provideRunningTerminals(port: RunningTerminalsPort): void;
  /** チャットをほかのプロジェクトへ移したときを聞く（子チャットもそれぞれ。tasks が createTasks の中で登録し、タスクとのつながりを外す） */
  onProjectMoved(fn: (moved: ProjectMoved) => void): void;
  /** チャットの作業場所を移したときを聞く（どの理由でも。from = 移る前の作業場所。tasks が、離れたワークツリーのブランチを覚える） */
  onMoved(fn: (chatId: number, from: WorkplaceRef) => void): void;
}

/** 作業場所の移動: 移す関数・ルート（別のプロジェクトへ・作業場所・予約の取り消し）・AI が作業場所を移す予約のツール（move_workplace・cancel_workplace_move）と、移したあと最初の実行に添える知らせ */
export function createWorkplaceMove(k: Kernel, deps: WorkplaceMoveDeps): CoreFeature<WorkplaceMoveApi> {
  const { store, runner, moveBases, sessionTrash } = deps.chat;
  const projectMoved: ((moved: ProjectMoved) => void)[] = [];
  const placeMoved: ((chatId: number, from: WorkplaceRef) => void)[] = [];
  const mover = createMover({
    bus: k.bus,
    store,
    providers: deps.ai.providers,
    sessionTrash,
    runner,
    uploads: deps.uploads,
    projectMoved: (moved) => {
      for (const fn of projectMoved) fn(moved);
    },
    moved: (chatId, from) => {
      for (const fn of placeMoved) fn(chatId, from);
    },
  });
  let running: RunningTerminalsPort | null = null;
  const terminals = () => running;
  const { workplace } = k;
  const now = () => k.clock.now();
  deps.chat.provideReservedMover(createReservedMover({ store, runner, mover, terminals, workplace, now, moveBases, reservedFolders: () => runner.reservedFolders(), baseOf: (chatId) => runner.reservationOf(chatId)?.move.to.base }));
  deps.trash.addSweepStep(async () => {
    const inUse = new Set(store.outbox.reservations().flatMap(({ row: { move } }) => [readWork(move.work)?.sha, move.to.base_sha].filter((sha) => typeof sha === "string")));
    for (const project of store.projects.list()) {
      // フォルダのない・Git でないプロジェクトに控えはない（1 つの失敗で、ほかのプロジェクトの片付けを止めない）
      if (fs.existsSync(project.repo_path)) await dropCarryBackups(project.repo_path, now() - TRASH_KEEP_MS, inUse).catch(() => {});
    }
  });
  deps.chat.addTurnContributor(workplaceMoveTurnParts(store));
  // プロジェクトの本体のフォルダを変えたら、作業フォルダが変わるので、作業場所を移すのと同じく会話を新しいセッションに写して区切りを置く（本体のチャットも）
  deps.projects.afterRepoMove(async (project, moves) => {
    const chats = store.chats.list({ projectId: project.id, includeArchived: true });
    for (const chat of chats) {
      const to = chat.worktree_path ? (moves.get(chat.worktree_path) ?? null) : null;
      await mover.move(chat.id, { worktreePath: to, reason: "folder_moved", fromDir: chat.worktree_path ?? project.repo_path });
    }
    // ゴミ箱にあるチャットも付け替える（戻したときに消えた作業場所を指さないように）
    const used = new Set(chats.flatMap((chat) => (chat.worktree_path ? [chat.worktree_path] : [])));
    for (const from of used) store.chats.replaceWorktree(project.id, from, moves.get(from) ?? null);
  });
  // AI の移す予約と、片付けの予約の読み取り（作業の終わりの予約は chat の入れ物）
  const reservations: AiWorkplaceDeps["reservations"] = {
    reserve: (chatId, plan) => reserveMove({ store, runner, terminals, workplace, now, moveBases, mover }, chatId, plan),
    cancel: (chatId) => runner.cancelTurnEnd(chatId, "move_workplace") !== null,
    finishing: (chatId) => runner.hasTurnEnd(chatId, "finish_worktree"),
    reservedFolders: () => runner.reservedFolders(),
  };
  return {
    name: "workplaceMove",
    api: { ...mover, provideRunningTerminals: (port) => void (running = port), onProjectMoved: (fn) => void projectMoved.push(fn), onMoved: (fn) => void placeMoved.push(fn) },
    aiTools: [workplaceToolGroup({ store, reservations, runner, terminals, now })],
    routes: [workplaceMoveRoutes({ store, runner, mover, terminals, workplace, now, moveBases, chatParam: deps.chat.chatParam })],
  };
}
