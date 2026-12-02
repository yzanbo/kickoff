// 全変更の形（作業場所ごとに残っているもの。数え方はワークツリーを消す前の確かめ WorktreeRemovalInfo と同じ）
import type { WorktreeRemovalInfo } from "@shared/git/types";

/** 作業場所 1 つに残っているもの（全変更の行。unpushed は has_remote が false なら 0） */
export interface WorkplaceChanges extends Pick<WorktreeRemovalInfo, "branch" | "changes" | "unpushed" | "only_here" | "has_remote"> {
  /** 作業するフォルダ（GitWorktree の path。本体は null = チャットの worktree_path と同じ） */
  worktree: string | null;
  /** 作業場所として使えない（フォルダがない・取り出したブランチにプロジェクトのフォルダがない = isUsableWorktree でない）。変更は開けず、消すことはできる */
  missing: boolean;
}

/** プロジェクト 1 つの作業場所（本体が先、ワークツリーは git の並び） */
export interface ProjectChanges {
  project_id: number;
  /** Git で管理しているか（していなければ workplaces は空） */
  repo: boolean;
  workplaces: WorkplaceChanges[];
  /** 数えられなかった理由（数えられたら null） */
  error: string | null;
}

/** 全変更の数（GET /api/worktree-changes。渡したプロジェクトの順） */
export interface AllChanges {
  projects: ProjectChanges[];
}
