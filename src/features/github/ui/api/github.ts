import type { GitHubCreatedIssue, GitHubMergeBody, GitHubMergeResult, GitHubNewIssueBody, GitHubPullWorktree, GitHubReviewBody, GitHubStateBody, GitHubCheckoutPlace, GitHubConnection, GitHubIssueDetail, GitHubItemPage, GitHubLabel, GitHubListFilter, GitHubPullDetail, GitHubPullFiles, GitHubRepoMeta } from "@shared/github/types";
import type { GitHubKind } from "@shared/chat/types";
import type { ProjectGitHub } from "@shared/git/types";
import { githubMineContract, githubPrContract, type CreatePullRequestBody } from "@shared/github/contract";
import { client } from "@/foundation/ui/api/client";
import { request, withQuery } from "@/foundation/ui/api/http";
import { workdirInput, type GitTarget } from "@/foundation/ui/api/workdir";

/** 作業場所のブランチの PR・全 GitHub のいちばん上の欄の呼び手（取り決めは @shared/github/contract.ts） */
const prApi = client(githubPrContract);
const mineApi = client(githubMineContract);

/** GitHub の画面（連携先のリポジトリの issue・PR を読む。コアの routes/github.ts）。中身はいつも GitHub に聞き直したもの */
export const githubApi = {
  /** 作業場所のブランチの PR（なければ null） */
  pullRequest: (target: GitTarget) => prApi("GET /api/projects/:projectId/git/pr", workdirInput(target)),
  /** PR を作る（取り決め CreatePullRequestBody。画面からは、送り先を聞く createPullRequestAsking（createPullRequest.ts）を使う） */
  createPullRequest: (target: GitTarget, body: CreatePullRequestBody) => prApi("POST /api/projects/:projectId/git/pr", { ...workdirInput(target), body }),
  /** プロジェクトの GitHub の連携（設定の「GitHub」: gh に入っているアカウント・GitHub の remote・自動の連携先・いまの連携先） */
  projectGitHub: (projectId: number) => request<ProjectGitHub>("GET", `/api/projects/${projectId}/github`),
  /** 全 GitHub の「自分に関わるもの」（渡したプロジェクトの連携先の中だけ。並びはサイドバーの順で、同じリポジトリなら先のプロジェクトのもの） */
  githubMine: (kind: GitHubKind, projectIds: readonly number[]) => mineApi("GET /api/github/mine", { query: { kind, projects: projectIds.join(",") } }),
  /** 全 GitHub の「失敗している実行」（範囲と並びは githubMine と同じ） */
  githubFailingRuns: (projectIds: readonly number[]) => mineApi("GET /api/github/failing-runs", { query: { projects: projectIds.join(",") } }),
  /** 連携の状態（使えなければ reason に理由と直し方） */
  githubConnection: (projectId: number) => request<GitHubConnection>("GET", `/api/projects/${projectId}/github/connection`),
  /** 絞り込みの候補（ラベル・マイルストーン・担当にできる人） */
  githubMeta: (projectId: number) => request<GitHubRepoMeta>("GET", `/api/projects/${projectId}/github/meta`),
  /** 一覧（cursor = 続き。refresh = 覚えたものを使わずに聞き直す） */
  githubItems: (projectId: number, f: GitHubListFilter, opts: { cursor?: string | null; refresh?: boolean } = {}) =>
    request<GitHubItemPage>(
      "GET",
      withQuery(`/api/projects/${projectId}/github/items`, {
        kind: f.kind,
        state: f.state,
        mine: f.mine,
        labels: f.labels.length ? f.labels.join(",") : null,
        assignees: f.assignees.length ? f.assignees.join(",") : null,
        milestones: f.milestones.length ? f.milestones.join("\n") : null,
        q: f.text.trim() || null,
        sort: f.sort,
        cursor: opts.cursor,
        refresh: opts.refresh ? "1" : null,
      }),
    ),
  /** コアが最後に取った中身（GitHub に聞かない。なければ null）。開き直したときに先に出し、githubIssue / githubPull の答えで差し替える */
  githubCachedDetail: (projectId: number, kind: GitHubKind, number: number) =>
    request<GitHubIssueDetail | GitHubPullDetail | null>("GET", `/api/projects/${projectId}/github/${kind === "pr" ? "pulls" : "issues"}/${number}?cached=1`),
  githubIssue: (projectId: number, number: number) => request<GitHubIssueDetail>("GET", `/api/projects/${projectId}/github/issues/${number}`),
  githubPull: (projectId: number, number: number) => request<GitHubPullDetail>("GET", `/api/projects/${projectId}/github/pulls/${number}`),
  githubPullFiles: (projectId: number, number: number) => request<GitHubPullFiles>("GET", `/api/projects/${projectId}/github/pulls/${number}/files`),
  /** PR のブランチのワークツリー（いまあればそれ、なければ PR の元のブランチを取ってきて作る。レビューコメントで直す） */
  githubPullWorktree: (projectId: number, number: number) => request<GitHubPullWorktree>("POST", `/api/projects/${projectId}/github/pulls/${number}/worktree`),
  // ---- 書き込み。様子が変わるだけのものは何も返さないので、呼んだ側が中身を取り直す ----
  /** issue・PR にコメント（Markdown） */
  githubComment: (projectId: number, number: number, body: string) => request<void>("POST", `/api/projects/${projectId}/github/items/${number}/comments`, { body }),
  /** 閉じる / 開き直す（reason は issue を閉じるときの閉じ方） */
  githubSetState: (projectId: number, kind: GitHubKind, number: number, body: GitHubStateBody) =>
    request<void>("POST", `/api/projects/${projectId}/github/${kind === "pr" ? "pulls" : "issues"}/${number}/state`, body),
  /** ラベルを置き換える（付けるものすべて）。付いたあとのラベル */
  githubSetLabels: (projectId: number, number: number, labels: string[]) => request<GitHubLabel[]>("PUT", `/api/projects/${projectId}/github/items/${number}/labels`, { labels }),
  githubCreateIssue: (projectId: number, body: GitHubNewIssueBody) => request<GitHubCreatedIssue>("POST", `/api/projects/${projectId}/github/issues`, body),
  /** PR のレビューを送る（ためた行のコメントもまとめて） */
  githubReview: (projectId: number, number: number, body: GitHubReviewBody) => request<void>("POST", `/api/projects/${projectId}/github/pulls/${number}/reviews`, body),
  githubReplyThread: (projectId: number, number: number, threadId: string, body: string) =>
    request<void>("POST", `/api/projects/${projectId}/github/pulls/${number}/threads/${encodeURIComponent(threadId)}/replies`, { body }),
  githubResolveThread: (projectId: number, number: number, threadId: string, resolved: boolean) =>
    request<void>("POST", `/api/projects/${projectId}/github/pulls/${number}/threads/${encodeURIComponent(threadId)}/resolve`, { resolved }),
  githubMerge: (projectId: number, number: number, body: GitHubMergeBody) => request<GitHubMergeResult>("POST", `/api/projects/${projectId}/github/pulls/${number}/merge`, body),
  /** PR のブランチを取り出す（worktree = ワークツリー / main = 本体のブランチを切り替える） */
  githubCheckout: (projectId: number, number: number, place: GitHubCheckoutPlace) =>
    request<GitHubPullWorktree>("POST", `/api/projects/${projectId}/github/pulls/${number}/checkout`, { place }),
};
