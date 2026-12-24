// 片付けが使う、ワークツリーとブランチを調べる・消す関数の形（worktrees の WorktreeRemoval がそのまま合う）
import type { Chat } from "@shared/chat/types";
import type { FolderState, GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import type { WorktreeItem } from "@shared/tasks/closing";
import type { WorktreeLoss } from "@shared/worktrees/loss";
import type { RemoteBranchTarget, RemoteDeleteRequest, RemoteVerdict } from "@shared/worktrees/remoteBranch";
import type { WorkplaceHold } from "@/features/chat/core/index";

/** 失うコミットを数えるときに除くもの（一緒に消すブランチと、GitHub の答えから分かったもの = CountedWith） */
export interface AlsoDeleting {
  branches: readonly string[];
  remotes: readonly string[];
  merged: readonly string[];
}

/** ワークツリーとブランチを調べる・消す関数（worktrees の WorktreeRemoval。組み立てが両方を作ったときだけつなぐ = タスクだけのテストで Docker やターミナルを作らない） */
export interface TaskWorktreesSource {
  list(project: Project): Promise<GitWorktree[]>;
  /** どれかのプロジェクトの本体のフォルダが、その中にあるか（消せない。別のものに替わったフォルダなら、記録を外すだけなので false） */
  holdsProject(project: Project, worktree: GitWorktree): Promise<boolean>;
  usersOf(worktree: GitWorktree, list: GitWorktree[]): Chat[];
  folderOf(project: Project, worktree: GitWorktree): Promise<Pick<WorktreeItem, "folder" | "missing_volume">>;
  /** 消すと失うもの（root が null なら、ワークツリーのないブランチ） */
  lossOf(project: Project, target: Pick<GitWorktree, "branch" | "head"> & { root: string | null }, also: AlsoDeleting): Promise<WorktreeLoss>;
  extrasOf(worktree: GitWorktree): WorktreeItem["extras"];
  /** そのブランチを元に移る予約をしたチャットの名前（なければ null。あれば、ブランチは消せない） */
  movingFrom(project: Project, branch: string): Promise<string | null>;
  /** 消す（branchDeleted = 手元のブランチも消えた・remoteStarted = GitHub 側を消し始めた。頼んでも、手元のブランチを消せなければどちらも false になる） */
  remove(
    project: Project,
    worktree: GitWorktree,
    opts: { force: boolean; folder: FolderState; seen: { branch: string | null; tip: string | null }; deleteBranch: boolean; remote: RemoteDeleteRequest | null; downVolumes: boolean; dropDbConnections: boolean; closeTerminals: boolean; windowId: string | null; hold: WorkplaceHold },
  ): Promise<{ failedMoves: { chatId: number; reason: string }[]; branchDeleted: boolean; remoteStarted: boolean; warning: string | null }>;
  /** ワークツリーのないブランチを消す（取り出している作業場所がある・先が seenTip から動いていれば投げる）。warning = 消えたが、ゴミ箱の控えを合わせられなかった文 */
  removeBranch(project: Project, branch: string, opts: { seenTip: string | null; windowId: string | null }): Promise<{ warning: string | null }>;
  /** 手元のブランチに当たる GitHub 側の相手（いつも同じ名前。リモートがなければ null）と、名前の違う追いかけ先 */
  remoteTargetOf(project: Project, branch: string): Promise<{ target: RemoteBranchTarget | null; crossed: string | null }>;
  /** GitHub 側のブランチを消してよいかを確かめる（投げない） */
  checkRemote(project: Project, target: RemoteBranchTarget): Promise<{ verdict: RemoteVerdict; merged_heads: string[] }>;
  /** GitHub 側のブランチを消す後片付けを始める（済むのは待たない。始められなければ投げる） */
  removeRemote(project: Project, request: RemoteDeleteRequest, windowId: string | null): Promise<void>;
}

/** ワークツリーのないブランチの、失うものを数える相手 */
export const branchTarget = (branch: string) => ({ branch, head: "", root: null });
