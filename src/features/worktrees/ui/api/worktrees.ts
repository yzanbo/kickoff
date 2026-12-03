import type { BranchSuggestions, WorktreePrNotice, WorktreeRemovalInfo } from "@shared/git/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { WorktreeEnvSetupResult } from "@shared/worktrees/envTypes";
import type { WorktreeRemoveResult } from "@shared/worktrees/contract";
import type { AllChanges } from "@shared/worktrees/types";
import { request, withQuery } from "@/foundation/ui/api/http";

/** プロジェクトのワークツリー（一覧・作る・消す。コアの routes/worktrees.ts）。作る・消すと、そのあとの一覧が返る（消すときは裏で続ける後片付けの ID も） */
export const worktreesApi = {
  gitWorktrees: (projectId: number) => request<GitWorktree[]>("GET", `/api/projects/${projectId}/git/worktrees`),
  addWorktree: (projectId: number, branch: string) => request<GitWorktree[]>("POST", `/api/projects/${projectId}/git/worktrees`, { branch }),
  /**
   * ワークツリーを消す（force: コミットしていない変更があっても。deleteBranch: ブランチも消す = PR がマージされたあとの片付け。
   * downVolumes: Kickoff が組の名前を割り当てたワークツリーなら、そのコンテナとデータも消す。
   * dropDbConnections: このワークツリーの DB から作った DB クライアントの接続も消す。pullMain: 消したあと本体を最新にする = 後片付けで。
   * windowId: 頼んだ窓 = 後片付けの知らせに載る）
   */
  removeWorktree: (projectId: number, path: string, { force = false, deleteBranch = false, downVolumes = false, dropDbConnections = false, pullMain = false, windowId = null as string | null } = {}) =>
    request<WorktreeRemoveResult>("POST", `/api/projects/${projectId}/git/worktrees/remove`, {
      path,
      force,
      delete_branch: deleteBranch,
      down_volumes: downVolumes,
      drop_db_connections: dropDbConnections,
      pull_main: pullMain,
      window_id: windowId,
    }),
  /** ［AI で整える］: 覚えのないワークツリー（Kickoff の外で作ったものなど）なら手順を流し、そのワークツリーで「実行環境を整える（ブランチ）」のチャットを始める */
  setupWorktreeEnv: (projectId: number, path: string) => request<WorktreeEnvSetupResult>("POST", `/api/projects/${projectId}/git/worktrees/env-setup`, { path }),
  /** ワークツリーを消す前の確かめ（コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット） */
  worktreeRemovalInfo: (projectId: number, path: string) =>
    request<WorktreeRemovalInfo>("GET", withQuery(`/api/projects/${projectId}/git/worktrees/info`, { path })),
  /** 全変更の数（渡したプロジェクトの作業場所ごとの、コミットしていない変更・プッシュしていないコミット・このブランチにしかないコミット。コアの routes/allChanges.ts） */
  worktreeChanges: (projectIds: readonly number[]) => request<AllChanges>("GET", withQuery("/api/worktree-changes", { projects: projectIds.join(",") })),
  /** ワークツリーの PR の知らせ（マージされた・マージせずに閉じられた。コアの routes/worktreePrs.ts） */
  worktreePrs: () => request<WorktreePrNotice[]>("GET", "/api/worktree-prs"),
  /** 窓に戻ったときに GitHub に聞き直す（30 秒以内はまとめる）。聞き直したあとの知らせ */
  refreshWorktreePrs: () => request<WorktreePrNotice[]>("POST", "/api/worktree-prs/refresh"),
  /** 確認を閉じた（同じ PR では確認を出し直さない） */
  dismissWorktreePr: (projectId: number, prNumber: number) => request<void>("POST", `/api/projects/${projectId}/worktree-prs/${prNumber}/dismiss`),
  /** やりたいことの文から、新しいワークツリーのブランチ名の案を AI に作ってもらう（いまあるブランチとかぶらないもの） */
  suggestBranches: (projectId: number, summary: string) =>
    request<BranchSuggestions>("POST", `/api/projects/${projectId}/git/branch-suggestions`, { summary }),
};
