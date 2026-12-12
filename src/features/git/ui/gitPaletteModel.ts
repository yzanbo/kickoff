// ⌘K の「コミット」「ブランチ」の節の計算（純粋）: 最近開いたもので指す形・最近開いたコミットの題を読む組・AI のツールが開いたコミットの形
import type { OpenViewRequest } from "@shared/chat/openView";
import type { RecentEntry, RecentRef } from "@/features/palette/ui";

/** 最近開いたものでコミットを指す形（鍵は種類と id だけなので、id にプロジェクトを入れる。作業場所は本体なら null） */
export const commitRecentRef = (projectId: number, hash: string, worktree: string | null): RecentRef => ({ kind: "commit", id: `${projectId}:${hash}`, projectId, worktree });

/** 最近開いたものでブランチを指す形（id の決め方はコミットと同じ） */
export const branchRecentRef = (projectId: number, name: string, worktree: string | null): RecentRef => ({ kind: "branch", id: `${projectId}:${name}`, projectId, worktree });

/** AI のツールが開いたコミットを最近開いたものに載せる形（開いたチャットの作業場所で。ほかの種類は null） */
export const aiOpenedCommitRecent = (request: OpenViewRequest): RecentRef | null => (request.kind === "commit" ? commitRecentRef(request.project_id, request.hash, request.worktree) : null);

/** 最近開いたものの id のうち、プロジェクトの後ろ（コミットの番号・ブランチ名） */
export const refNameOf = (entry: Pick<RecentRef, "id">): string => entry.id.slice(entry.id.indexOf(":") + 1);

/** 最近開いたコミットの題を読む組（プロジェクトと作業場所ごとに 1 回。並びは最近開いた順の初めの組から） */
export interface CommitSubjectGroup {
  projectId: number;
  worktree: string | null;
  hashes: string[];
}

export function commitSubjectGroups(entries: readonly RecentEntry[]): CommitSubjectGroup[] {
  const groups = new Map<string, CommitSubjectGroup>();
  for (const e of entries) {
    if (e.projectId === null) continue;
    const worktree = e.worktree ?? null;
    const key = `${e.projectId}\0${worktree ?? ""}`;
    const group = groups.get(key) ?? { projectId: e.projectId, worktree, hashes: [] };
    group.hashes.push(refNameOf(e));
    groups.set(key, group);
  }
  return [...groups.values()];
}
