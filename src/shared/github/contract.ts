// GitHub の取り決め（作業場所のブランチの PR の 2 本は src/features/github/core/routes/pulls.ts、全 GitHub のいちばん上の欄は routes/mine.ts）。
// GitHub の画面・CI・PR の知らせのルートはまだ取り決めの外（P8-2h〜P8-2j で乗せる）
import { route, type Contract, type WorkdirQuery } from "@shared/foundation/contract";
import type { GitHubKind } from "@shared/chat/types";
import type { PullRequestInfo } from "@shared/git/types";
import type { CiFailingPage, GitHubMinePage } from "./types";

/** PR を作る本文（branch があれば、そのブランチをプッシュしてから PR にする。省けばいまのブランチで、まだプッシュしていなければ先にプッシュする） */
export interface CreatePullRequestBody {
  branch?: string;
}

export const githubPrContract = {
  /** 作業場所のブランチの PR（gh を使う。Git でない・ブランチがない・origin がなければ null） */
  "GET /api/projects/:projectId/git/pr": route<never, PullRequestInfo | null, WorkdirQuery>({ workdir: true }),
  /** PR を作る（タイトルと本文はコミットから。この作業場所の issue に結び付いたチャットがあれば Closes を足す） */
  "POST /api/projects/:projectId/git/pr": route<CreatePullRequestBody, PullRequestInfo, WorkdirQuery>({ workdir: true, status: 201 }),
} as const satisfies Contract;

/** 全 GitHub の「自分に関わるもの」のクエリ（projects はプロジェクトの ID を , でつないだもの。並びはサイドバーの順で、同じリポジトリなら先のプロジェクトのものにする） */
export interface GitHubMineQuery {
  kind: GitHubKind;
  projects: string;
}

/** 全 GitHub の「失敗している実行」のクエリ（projects は「自分に関わるもの」と同じ） */
export type CiFailingQuery = Pick<GitHubMineQuery, "projects">;

/** 全 GitHub のいちばん上の欄（この Mac のアプリの中だけ。GitHub 全体からは集めず、プロジェクトごとに選んだアカウントで聞く） */
export const githubMineContract = {
  /**
   * 渡したプロジェクトの連携先のリポジトリの中の、自分に関わる（レビュー依頼・担当・自分が作った・メンション）開いている issue・PR（行ごとに自分の役割）。
   * 同じアカウントのリポジトリは 1 回の検索にまとめる
   */
  "GET /api/github/mine": route<never, GitHubMinePage, GitHubMineQuery>(),
  /** 渡したプロジェクトの連携先のリポジトリの、ワークフローとブランチの組ごとの最新の実行が落ちているもの（リポジトリごとに新しい 100 件から） */
  "GET /api/github/failing-runs": route<never, CiFailingPage, CiFailingQuery>(),
} as const satisfies Contract;
