// GitHub の取り決め（作業場所のブランチの PR の 2 本は src/features/github/core/routes/pulls.ts、全 GitHub のいちばん上の欄は routes/mine.ts、⌘K は routes/palette.ts）。
// GitHub の画面・CI・PR の知らせのルートはまだ取り決めの外（P8-2h〜P8-2j で乗せる）
import { route, type Contract, type WorkdirQuery } from "@shared/foundation/contract";
import type { GitHubKind } from "@shared/chat/types";
import type { PushDestination } from "@shared/git/pushTarget";
import type { PullRequestInfo } from "@shared/git/types";
import type { CiRunPage, CiRunSet, CiSeenRuns } from "./ciTypes";
import type { CiFailingPage, GitHubItemList, GitHubItemPage, GitHubMinePage, GitHubSeenItems } from "./types";

/** PR を作る本文（branch があれば、そのブランチをプッシュしてから PR にする。省けばいまのブランチで、まだプッシュしていなければ先にプッシュする） */
export interface CreatePullRequestBody {
  branch?: string;
  /** 追いかけ先の名前がずれているときの送り先（PR は同じ名前のブランチから作るので same_name だけ。要るのに省けば 409 の PUSH_TARGET_REQUIRED） */
  destination?: PushDestination;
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

/** ⌘K で issue・PR を探すクエリ（q は打った言葉。cursor は続きの頁の印） */
export interface GitHubFindQuery {
  kind: GitHubKind;
  q: string;
  cursor?: string;
}

/** 番号で引くクエリ（refs は「pr:12」「issue:5」を , でつないだもの） */
export interface GitHubLookupQuery {
  refs: string;
}

/** CI の実行の頁のクエリ（page は 1 から） */
export interface CiRunPageQuery {
  page: number;
}

/** CI の実行を ID で引くクエリ（ids は , でつないだもの） */
export interface CiLookupQuery {
  ids: string;
}

/**
 * ⌘K の PR・Issue・CI の実行（この Mac のアプリの中だけ。GitHub の画面と同じく、プロジェクトの連携先にプロジェクトで選んだアカウントで聞く）。
 * GitHub・CI の画面と ⌘K が GitHub から読んだものはコアが覚え（DB に持たない）、seen はそれを GitHub に聞かずに返す
 */
export const githubPaletteContract = {
  /** 最後に読んだ issue・PR（読んだのが新しいものが先。連携先がなければ空） */
  "GET /api/projects/:projectId/github/seen": route<never, GitHubSeenItems>(),
  /** issue・PR を打った言葉で探す（開いている・閉じたものすべて。並びは GitHub の合い方の順。番号だけなら、その番号のものを先頭に） */
  "GET /api/projects/:projectId/github/find": route<never, GitHubItemPage, GitHubFindQuery>(),
  /** 番号で引く（覚えたものから。なければ GitHub に聞く。聞けなければ覚えたものだけ。種類が違う番号は返さない） */
  "GET /api/projects/:projectId/github/lookup": route<never, GitHubItemList, GitHubLookupQuery>(),
  /** 最後に読んだ CI の実行（読んだのが新しいものが先。連携先がなければ空） */
  "GET /api/projects/:projectId/ci/seen": route<never, CiSeenRuns>(),
  /** CI の実行を新しいほうから 1 頁（文で探す API がないので、⌘K が読んだ分の中で照合する） */
  "GET /api/projects/:projectId/ci/pages": route<never, CiRunPage, CiRunPageQuery>(),
  /** CI の実行を ID で引く（覚えたものから。なければ GitHub に聞く。聞けなければ覚えたものだけ） */
  "GET /api/projects/:projectId/ci/lookup": route<never, CiRunSet, CiLookupQuery>(),
} as const satisfies Contract;
