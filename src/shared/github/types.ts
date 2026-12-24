// GitHub の画面（プロジェクトの連携先のリポジトリの issue・PR を読む）の形。中身は DB に持たず、開くたびに GitHub に聞く
import type { CiRun, CiState } from "./ciTypes";
import type { GitHubKind } from "@shared/chat/types";


/** 一覧の状態の絞り込み（merged は PR だけ） */
export const GITHUB_STATE_FILTERS = ["open", "closed", "merged", "all"] as const;
export type GitHubStateFilter = (typeof GITHUB_STATE_FILTERS)[number];
export const GITHUB_STATE_FILTER_LABELS: Record<GitHubStateFilter, string> = { open: "開いている", closed: "閉じた", merged: "マージ済み", all: "すべて" };

/** 「自分」の素早い絞り込み（issue は担当・作成・メンション、PR は作成・レビュー依頼・担当・メンション） */
export const GITHUB_MINE_FILTERS = ["assigned", "created", "review_requested", "mentioned"] as const;
export type GitHubMineFilter = (typeof GITHUB_MINE_FILTERS)[number];
export const GITHUB_MINE_FILTER_LABELS: Record<GitHubMineFilter, string> = {
  assigned: "自分が担当",
  created: "自分が作成",
  review_requested: "レビューを頼まれた",
  mentioned: "自分へのメンション",
};
/** 全 GitHub の「自分に関わるもの」の行の役割のバッジ（値は「自分」の絞り込みと同じ） */
export const GITHUB_MINE_ROLE_LABELS: Record<GitHubMineFilter, string> = { assigned: "担当", created: "作成", review_requested: "レビュー依頼", mentioned: "メンション" };

/** 並べ方 */
export const GITHUB_SORTS = ["updated", "created", "comments"] as const;
export type GitHubSort = (typeof GITHUB_SORTS)[number];
export const GITHUB_SORT_LABELS: Record<GitHubSort, string> = { updated: "更新が新しい順", created: "作成が新しい順", comments: "コメントが多い順" };

/** 一覧の絞り込み（既定は開いているもの・更新が新しい順） */
export interface GitHubListFilter {
  kind: GitHubKind;
  state: GitHubStateFilter;
  mine: GitHubMineFilter | null;
  labels: string[];
  /** 担当のログイン名（いくつか選べば、どれかが担当のもの） */
  assignees: string[];
  /** マイルストーンの名前（いくつか選べば、どれかに入っているもの） */
  milestones: string[];
  /** チップにならない残りの検索の文字（GitHub の検索の書き方も使える: is:draft・author:… など） */
  text: string;
  sort: GitHubSort;
}

/** GitHub のユーザー（消えたユーザーは ghost） */
export interface GitHubUser {
  login: string;
  avatar_url: string | null;
}

export interface GitHubLabel {
  name: string;
  /** 6 桁の 16 進（# なし） */
  color: string;
}

/** issue・PR の状態（merged は PR だけ） */
export type GitHubItemState = "open" | "closed" | "merged";

/** PR のレビューの決まり（必要なレビューがない・設定していなければ null） */
export type GitHubReviewDecision = "approved" | "changes_requested" | "review_required";

/** 一覧の 1 件 */
export interface GitHubItem {
  kind: GitHubKind;
  number: number;
  title: string;
  state: GitHubItemState;
  /** issue の閉じ方（completed = 完了・not_planned = やらない・duplicate = 重複） */
  state_reason: string | null;
  url: string;
  author: GitHubUser | null;
  labels: GitHubLabel[];
  assignees: GitHubUser[];
  milestone: string | null;
  comments: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  /** PR だけ（issue は false・null） */
  is_draft: boolean;
  review_decision: GitHubReviewDecision | null;
  /** CI のまとめの成否（success・failure・pending。チェックがなければ null） */
  checks: CiState | null;
  head_ref: string | null;
  base_ref: string | null;
}

/** リポジトリと番号で指す PR・Issue（タスクの GitHub 紐づけ。連携先でないリポジトリも指せる。repo は「持ち主/名前」） */
export interface GitHubNumberRef {
  host: string;
  repo: string;
  number: number;
}

/**
 * 番号で引いた PR・Issue の要約（タスクの「GitHub」欄の行と、AI に渡すタスクの文。ブランチ・CI・レビュー・マージのことは PR だけで、issue は null）。
 * AI に渡す文は CI・衝突・承認を使わない（変わるたびに、タスクの文脈が丸ごと添え直されるため）
 */
export interface GitHubItemSummary
  extends Pick<GitHubItem, "kind" | "number" | "title" | "state" | "state_reason" | "url" | "is_draft" | "review_decision" | "checks" | "head_ref" | "base_ref"> {
  /** PR の元のリポジトリの持ち主（フォークの PR なら、引いたリポジトリの持ち主と違う。issue と、元のリポジトリが消された PR は null） */
  head_owner: string | null;
  /** マージ先と衝突しているか（GitHub がまだ計算していなければ null。衝突なしと言い切らない） */
  merge_conflict: boolean | null;
  /** 承認の数（人ごとのいちばん新しい賛否のレビュー） */
  approvals: number | null;
  /** マージした日時（ISO。マージしていなければ null） */
  merged_at: string | null;
}

/**
 * 番号で引いた結果。found = 取れた・missing = GitHub は答えたが、ない（このアカウントでは見られないものも同じ）・
 * failed = GitHub に聞けなかった（つながらない・ログインしていない・使用量の上限など。reason は分かる文。
 * unreachable = GitHub につながらなかった（名前を引けない・断られた・応答がない・時間切れ）。使う側が待たないのはこのときだけ）
 */
export type GitHubItemLookup = { status: "found"; item: GitHubItemSummary } | { status: "missing" } | { status: "failed"; reason: string; unreachable: boolean };

/** 一覧の 1 回分（cursor は続きを読む印。なければ終わり） */
export interface GitHubItemPage {
  items: GitHubItem[];
  total: number;
  cursor: string | null;
  /** 取った時刻（ISO） */
  fetched_at: string;
}

/** ⌘K の PR・Issue の行のもと（番号で引いたもの） */
export interface GitHubItemList {
  items: GitHubItem[];
}

/** ⌘K の最後に読んだ issue・PR（repo は連携先の「持ち主/名前」。GitHub の remote がなければ null で、⌘K は GitHub に聞かない） */
export interface GitHubSeenItems extends GitHubItemList {
  repo: string | null;
}

/** 全 GitHub の「自分に関わるもの」の 1 件（どのプロジェクトの連携先のものか。同じリポジトリのプロジェクトがいくつもあれば、渡した並びの先のもの） */
export interface GitHubMineItem {
  project_id: number;
  /** 連携先のリポジトリ（「持ち主/名前」） */
  repo: string;
  item: GitHubItem;
  /** 自分の役割（当てはまるものすべて。並びは GITHUB_MINE_FILTERS） */
  roles: GitHubMineFilter[];
}

/** 聞けなかったプロジェクト（同じアカウントでまとめて聞いたもの）と、その理由 */
export interface GitHubMineFailure {
  project_ids: number[];
  message: string;
}

/** 全 GitHub の「自分に関わるもの」（更新が新しい順） */
export interface GitHubMinePage {
  items: GitHubMineItem[];
  /** どれかの検索が 1 回で読む上限を超え、古いものを省いた */
  truncated: boolean;
  failures: GitHubMineFailure[];
  /** 取った時刻（ISO） */
  fetched_at: string;
}

/** 全 GitHub の「失敗している実行」の 1 件（どのプロジェクトの連携先のものか。同じリポジトリのプロジェクトがいくつもあれば、渡した並びの先のもの） */
export interface CiFailingRun {
  project_id: number;
  /** 連携先のリポジトリ（「持ち主/名前」） */
  repo: string;
  run: CiRun;
}

/** 全 GitHub の「失敗している実行」（ワークフローとブランチの組ごとの最新が落ちているもの。終わったのが新しい順） */
export interface CiFailingPage {
  runs: CiFailingRun[];
  /** 聞けなかったプロジェクト（同じリポジトリのもの）と、その理由 */
  failures: GitHubMineFailure[];
  /** 取った時刻（ISO） */
  fetched_at: string;
}

/** 連携の状態（GitHub の画面の頭。使えなければ reason に直し方） */
export interface GitHubConnection {
  /** 連携先のホスト（github.com など。GitHub の remote がなければ null） */
  host: string | null;
  /** 連携先のリポジトリ（「持ち主/名前」。GitHub の remote がなければ null） */
  repo: string | null;
  /** 使うアカウント（gh でいま有効なもの・プロジェクトで選んだもの。わからなければ null） */
  account: string | null;
  /** 使えないときの理由と直し方（使えれば null） */
  reason: string | null;
}

/** 絞り込みの候補（ラベル・マイルストーン・担当にできる人） */
export interface GitHubRepoMeta {
  repo: string;
  viewer: string;
  labels: GitHubLabel[];
  milestones: string[];
  assignees: GitHubUser[];
}

/** issue・PR の出来事（会話の流れの 1 つ） */
export type GitHubTimelineEntry =
  | { type: "comment"; id: string; author: GitHubUser | null; created_at: string; body_html: string; body_markdown: string; url: string | null }
  | {
      type: "review";
      id: string;
      author: GitHubUser | null;
      created_at: string;
      /** approved / changes_requested / commented / dismissed */
      state: string;
      body_html: string;
      body_markdown: string;
      /** このレビューで付けた行のスレッドの ID（中身は PR の review_threads） */
      thread_ids: string[];
    }
  | { type: "commits"; id: string; created_at: string; author: GitHubUser | null; commits: { oid: string; message: string }[] }
  | { type: "event"; id: string; actor: GitHubUser | null; created_at: string; text: string };

/** PR の行のスレッド（差分の中に出す） */
export interface GitHubReviewThread {
  id: string;
  path: string;
  /** 新しい側の行（消した行へのスレッドは古い側の行 original_line で） */
  line: number | null;
  original_line: number | null;
  /** LEFT = 古い側・RIGHT = 新しい側 */
  side: "LEFT" | "RIGHT";
  resolved: boolean;
  outdated: boolean;
  /** 自分が返信できる */
  can_reply: boolean;
  /** 自分が解決済みにできる（解決済みなら、戻せる） */
  can_resolve: boolean;
  comments: { id: string; author: GitHubUser | null; created_at: string; body_html: string; /** 書いたままの Markdown（AI に渡す文に使う） */ body_markdown: string; diff_hunk: string; url: string | null }[];
}

/** PR のチェック 1 つ */
export interface GitHubCheck {
  name: string;
  /** ワークフローの名前（GitHub Actions のとき） */
  workflow: string | null;
  state: CiState;
  /** 状態だけでは分からない終わり方（時間切れ・対応が要る・知らない conclusion。なければ null） */
  detail: string | null;
  description: string | null;
  url: string | null;
  /** GitHub Actions の実行とジョブの ID（Kickoff の中でログを開く。外の CI は null） */
  run_id: number | null;
  job_id: number | null;
  /** 始まった・終わった時刻（ISO。所要時間に使う。外の CI の状態・まだ始まっていなければ null） */
  started_at: string | null;
  completed_at: string | null;
}

/** issue を閉じる PR（本文の「Closes #n」・手で結び付けたもの） */
export interface GitHubLinkedPull {
  number: number;
  title: string;
  state: GitHubItemState;
  is_draft: boolean;
}

/** issue の中身 */
export interface GitHubIssueDetail {
  item: GitHubItem;
  body_html: string;
  /** 本文の書いたままの Markdown（AI に渡す文に使う。コメント・レビューも同じ） */
  body_markdown: string;
  timeline: GitHubTimelineEntry[];
  /** 出来事が多くて途中までしか読めなかった */
  timeline_truncated: boolean;
  /** issue を閉じる PR（PR は空） */
  linked_pulls: GitHubLinkedPull[];
  /** 自分にできること */
  viewer: GitHubViewerAbilities;
  fetched_at: string;
}

/** PR の中身（会話・チェック。変更は別に読む） */
export interface GitHubPullDetail extends GitHubIssueDetail {
  additions: number;
  deletions: number;
  changed_files: number;
  /** 最新のコミット（変わったら「変更」を取り直す） */
  head_sha: string | null;
  head_owner: string | null;
  mergeable: "mergeable" | "conflicting" | "unknown";
  merge_state: GitHubMergeState;
  /** リポジトリが許すマージの方式 */
  merge_methods: GitHubMergeMethod[];
  /** 自分がマージできる（リポジトリへの書き込みの権限がある） */
  can_merge: boolean;
  /** 承認の数（人ごとのいちばん新しいレビューが承認のもの） */
  approvals: number;
  review_threads: GitHubReviewThread[];
  checks: GitHubCheck[];
}

/** PR の変更したファイル 1 つ（patch は unified diff の本体。大きすぎる・バイナリなら null） */
export interface GitHubPullFile {
  path: string;
  previous_path: string | null;
  /** added / removed / modified / renamed / copied / changed / unchanged */
  status: string;
  additions: number;
  deletions: number;
  patch: string | null;
}

export interface GitHubPullFiles {
  files: GitHubPullFile[];
  /** 多すぎて途中までしか読めなかった（GitHub は 3,000 件まで） */
  truncated: boolean;
  fetched_at: string;
}

// ---- 書く（コメント・閉じる / 開き直す・ラベル・issue の作成・レビューの送信・マージ・チェックアウト） ----

/** 自分（プロジェクトのアカウント）がこの issue・PR にできること（できないボタンは出さない） */
export interface GitHubViewerAbilities {
  can_close: boolean;
  can_reopen: boolean;
  can_label: boolean;
}

/** issue の閉じ方 */
export const GITHUB_CLOSE_REASONS = ["completed", "not_planned"] as const;
export type GitHubCloseReason = (typeof GITHUB_CLOSE_REASONS)[number];
export const GITHUB_CLOSE_REASON_LABELS: Record<GitHubCloseReason, string> = { completed: "完了として閉じる", not_planned: "対応しないとして閉じる" };

/** マージの方式（リポジトリが許すものだけを選べる） */
export const GITHUB_MERGE_METHODS = ["merge", "squash", "rebase"] as const;
export type GitHubMergeMethod = (typeof GITHUB_MERGE_METHODS)[number];
export const GITHUB_MERGE_METHOD_LABELS: Record<GitHubMergeMethod, string> = { merge: "マージコミットを作る", squash: "1 つにまとめる（squash）", rebase: "リベースして載せる（rebase）" };

/**
 * PR のマージの様子（GitHub の mergeStateStatus）: clean = マージできる・behind = base より古い・blocked = 保護ルールで止まっている（承認・チェック）・
 * dirty = 衝突・unstable = 必須でないチェックが落ちている・has_hooks = フックあり・draft = 下書き・unknown = まだ分からない
 */
export const GITHUB_MERGE_STATES = ["clean", "behind", "blocked", "dirty", "unstable", "has_hooks", "draft", "unknown"] as const;
export type GitHubMergeState = (typeof GITHUB_MERGE_STATES)[number];
/** 中身の見出しに出す、マージできるかの文 */
export const GITHUB_MERGE_STATE_LABELS: Record<GitHubMergeState, string> = {
  clean: "マージできる",
  behind: "base より古い",
  blocked: "保護ルールで止まっている",
  dirty: "衝突あり",
  unstable: "必須でないチェックが落ちている",
  has_hooks: "マージできる（フックあり）",
  draft: "下書き",
  unknown: "マージできるか確かめ中",
};

/** レビューの送り方 */
export const GITHUB_REVIEW_EVENTS = ["comment", "approve", "request_changes"] as const;
export type GitHubReviewEvent = (typeof GITHUB_REVIEW_EVENTS)[number];
export const GITHUB_REVIEW_EVENT_LABELS: Record<GitHubReviewEvent, string> = { comment: "コメント", approve: "承認", request_changes: "変更依頼" };

/** レビューにためた行のコメント（start_line があれば start_line〜line の範囲） */
export interface GitHubReviewDraftComment {
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  start_line: number | null;
  body: string;
}

/** PR のチェックアウトの行き先（新しいワークツリー / 本体） */
export const GITHUB_CHECKOUT_PLACES = ["worktree", "main"] as const;
export type GitHubCheckoutPlace = (typeof GITHUB_CHECKOUT_PLACES)[number];

// ---- HTTP API の本文と応答（コアのルートと画面で同じものを使う） ----

/** PR のブランチのワークツリー（POST /api/projects/:id/github/pulls/:number/worktree の応答。いまあればそれ、なければ作ったもの） */
export interface GitHubPullWorktree {
  /** 作業場所（本体で取り出しているなら null） */
  worktree_path: string | null;
  /** 手元のブランチ（元のブランチを remote に持っていればその名前、ほかの人の fork なら pr-N） */
  branch: string;
}

/** GitHub の issue・PR へのコメント（POST /api/projects/:id/github/items/:number/comments。Markdown） */
export interface GitHubCommentBody {
  body: string;
}

/** issue・PR を閉じる / 開き直す（POST …/github/issues|pulls/:number/state。reason は issue を閉じるときだけ） */
export interface GitHubStateBody {
  state: "open" | "closed";
  reason: GitHubCloseReason | null;
}

/** issue・PR のラベルを置き換える（PUT …/github/items/:number/labels。付けるラベルすべて） */
export interface GitHubLabelsBody {
  labels: string[];
}

/** 新しい issue（POST …/github/issues） */
export interface GitHubNewIssueBody {
  title: string;
  body: string;
  labels: string[];
  assignees: string[];
}

/** 作った issue */
export interface GitHubCreatedIssue {
  number: number;
  url: string;
}

/** PR のレビューを送る（POST …/github/pulls/:number/reviews。commit_id は見ていた最新のコミット） */
export interface GitHubReviewBody {
  event: GitHubReviewEvent;
  body: string;
  comments: GitHubReviewDraftComment[];
  commit_id: string | null;
}

/** 行のスレッドへの返信（POST …/github/pulls/:number/threads/:thread/replies） */
export interface GitHubThreadReplyBody {
  body: string;
}

/** 行のスレッドを解決済みにする / 戻す（POST …/github/pulls/:number/threads/:thread/resolve） */
export interface GitHubThreadResolveBody {
  resolved: boolean;
}

/** PR をマージする（POST …/github/pulls/:number/merge。sha は確認で見ていた最新のコミット。その後に積まれていたら GitHub が断る） */
export interface GitHubMergeBody {
  method: GitHubMergeMethod;
  sha: string | null;
}

/** マージの結果（sha はできたコミット） */
export interface GitHubMergeResult {
  sha: string | null;
}

/** PR のチェックアウト（POST …/github/pulls/:number/checkout。応答は GitHubPullWorktree） */
export interface GitHubCheckoutBody {
  place: GitHubCheckoutPlace;
}
