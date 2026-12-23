// 片付けが使う、ワークツリーとブランチを調べる・消す関数の形（worktrees の WorktreeRemoval がそのまま合う）
import type { Chat } from "@shared/chat/types";
import type { FolderState, GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { WorktreeItem } from "@shared/tasks/closing";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import type { WorkplaceHold } from "@/features/chat/core/index";

/** 一緒に消すブランチ（まとめて除いて数える） */
interface AlsoDeleting {
  branches: readonly string[];
  remotes: readonly string[];
}

/** ワークツリーとブランチを調べる・消す関数（worktrees の WorktreeRemoval。組み立てが両方を作ったときだけつなぐ = タスクだけのテストで Docker やターミナルを作らない） */
export interface TaskWorktreesSource {
  list(project: Project): Promise<GitWorktree[]>;
  usersOf(worktree: GitWorktree, list: GitWorktree[]): Chat[];
  folderOf(project: Project, worktree: GitWorktree): Promise<Pick<WorktreeItem, "folder" | "missing_volume">>;
  /** 消すと失うもの（root が null なら、ワークツリーのないブランチ） */
  lossOf(project: Project, target: Pick<GitWorktree, "branch" | "head"> & { root: string | null }, also: AlsoDeleting): Promise<WorktreeLoss>;
  extrasOf(worktree: GitWorktree): WorktreeItem["extras"];
  remove(
    project: Project,
    worktree: GitWorktree,
    opts: { force: boolean; folder: FolderState; deleteBranch: boolean; downVolumes: boolean; dropDbConnections: boolean; closeTerminals: boolean; windowId: string | null; hold: WorkplaceHold },
  ): Promise<{ failedMoves: { chatId: number; reason: string }[] }>;
  /** ワークツリーのないブランチを消す（取り出している作業場所があれば投げる） */
  removeBranch(project: Project, branch: string): Promise<void>;
}

/** ワークツリーのないブランチの、失うものを数える相手 */
export const branchTarget = (branch: string) => ({ branch, head: "", root: null });
