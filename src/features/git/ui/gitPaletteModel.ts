// ⌘K の「コミット」「ブランチ」の節の計算（純粋）: 最近開いたもので指す形・ブランチを選ぶ頼み・最近開いたコミットの題を読む組・AI のツールが開いたコミットの形
import type { OpenViewRequest } from "@shared/chat/openView";
import type { Project } from "@shared/projects/types";
import type { RecentRef } from "@/features/palette/ui";
import type { ProjectRecent, ToolViewOpenRequest } from "@/features/projects/ui";

/** 最近開いたものでコミットを指す形（id はコミットの番号。作業場所は本体なら null） */
export const commitRecentRef = (projectId: number, hash: string, worktree: string | null): RecentRef => ({ kind: "commit", id: hash, projectId, worktree });

/** 最近開いたものでブランチを指す形（id はブランチ名） */
export const branchRecentRef = (projectId: number, name: string, worktree: string | null): RecentRef => ({ kind: "branch", id: name, projectId, worktree });

/** 「履歴」でブランチを選ぶ頼み（⌘K の行と AI の open_tool_view で同じ。checkout しない。作業場所は本体なら null） */
export const branchRequest = (name: string, worktree: string | null): ToolViewOpenRequest => ({ kind: "branch", name, ...(worktree ? { worktree } : {}) });

/** AI のツールが開いたコミットを最近開いたものに載せる形（開いたチャットの作業場所で。ほかの種類は null） */
export const aiOpenedCommitRecent = (request: OpenViewRequest): RecentRef | null => (request.kind === "commit" ? commitRecentRef(request.project_id, request.hash, request.worktree) : null);

/** 最近開いたコミットの題を読む組（プロジェクトと作業場所ごとに 1 回。並びは最近開いた順の初めの組から） */
export interface CommitSubjectGroup {
  project: Project;
  worktree: string | null;
  hashes: string[];
}

export function commitSubjectGroups(recents: readonly ProjectRecent[]): CommitSubjectGroup[] {
  const groups = new Map<string, CommitSubjectGroup>();
  for (const { entry, project } of recents) {
    const worktree = entry.worktree ?? null;
    const key = JSON.stringify([project.id, worktree]);
    const group = groups.get(key) ?? { project, worktree, hashes: [] };
    group.hashes.push(entry.id);
    groups.set(key, group);
  }
  return [...groups.values()];
}
