// GitHub の画面が GitHub に聞く GraphQL（一覧・絞り込みの候補・issue / PR の中身）。答えの形は normalize.ts が API の形にする

const USER = "login avatarUrl";

const ITEM_COMMON = `number title state url createdAt updatedAt closedAt
  author { ${USER} }
  labels(first: 20) { nodes { name color } }
  assignees(first: 10) { nodes { ${USER} } }
  milestone { title }
  comments { totalCount }`;

/** 一覧の 1 件（issue と PR） */
const ITEM_FIELDS = `
  __typename
  ... on Issue { ${ITEM_COMMON} stateReason }
  ... on PullRequest { ${ITEM_COMMON} isDraft reviewDecision headRefName baseRefName
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }`;

/** 一覧（GitHub の新しい検索 ISSUE_ADVANCED。担当・マイルストーンの「どれか」に (… OR …) を使う。type: ISSUE ではマイルストーンを 2 つ書くと最後の 1 つしか効かない。q は @shared/github/searchQuery で作る） */
export const SEARCH_QUERY = `query($q: String!, $first: Int!, $after: String) {
  search(query: $q, type: ISSUE_ADVANCED, first: $first, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ${ITEM_FIELDS} }
  }
}`;

/** 番号で引く（⌘K の最近開いたもの。番号ごとに別名 n<番号>。issue か PR かは答えの __typename で分かる。numbers は確かめた正の整数） */
export const lookupQuery = (numbers: readonly number[]): string => `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    ${numbers.map((n) => `n${n}: issueOrPullRequest(number: ${n}) { ${ITEM_FIELDS} }`).join("\n    ")}
  }
}`;

/** 番号で引く PR・Issue の要約（タスクの GitHub 紐づけ。題名・状態・ブランチと、PR のマージを止めているもの） */
const SUMMARY_FIELDS = `
  __typename
  ... on Issue { number title state url stateReason }
  ... on PullRequest { number title state url isDraft headRefName baseRefName headRepositoryOwner { login } reviewDecision mergeable mergedAt
    latestOpinionatedReviews(first: 100) { nodes { state } }
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }`;

/**
 * いくつものリポジトリの番号を 1 回で引く（同じホストの分。リポジトリは別名 r<並び> で、持ち主と名前は変数 $owner<並び>・$name<並び>。
 * 番号は別名 n<番号>。issue か PR かは答えの __typename で分かる。numbers は確かめた正の整数で、リポジトリの中で重ねない）
 */
export function itemSummaryQuery(repos: readonly (readonly number[])[]): string {
  const vars = repos.map((_, i) => `$owner${i}: String!, $name${i}: String!`).join(", ");
  const parts = repos.map(
    (numbers, i) => `r${i}: repository(owner: $owner${i}, name: $name${i}) {
    ${numbers.map((n) => `n${n}: issueOrPullRequest(number: ${n}) { ${SUMMARY_FIELDS} }`).join("\n    ")}
  }`,
  );
  return `query(${vars}) {
  ${parts.join("\n  ")}
}`;
}

/**
 * 手元のブランチに当たる GitHub 側のブランチを消してよいかの材料（消すブランチのあるリポジトリ home と、その fork の元。withLinked なら別の連携先も）。
 * ref の保護は 3 か所で見る: branchProtectionRule は管理者にしか見えず、refUpdateRule は管理者でなくても見え、rules はルールセット。
 * PR の数はブランチの名前で絞ってから数えるので、ふつうは 1 ページに収まる（続きがあるかも読む）
 */
export function remoteBranchQuery(withLinked: boolean): string {
  const page = (states: string) => `pullRequests(states: ${states}, headRefName: $branch, first: 100) { pageInfo { hasNextPage } nodes { number headRefOid headRepository { nameWithOwner } } }`;
  const pulls = `nameWithOwner open: ${page("OPEN")} merged: ${page("MERGED")}`;
  return `query($owner: String!, $name: String!, $branch: String!, $ref: String!${withLinked ? ", $linkedOwner: String!, $linkedName: String!" : ""}) {
  home: repository(owner: $owner, name: $name) {
    ${pulls}
    isFork
    parent { ${pulls} }
    defaultBranchRef { name }
    ref(qualifiedName: $ref) { branchProtectionRule { allowsDeletions lockBranch } refUpdateRule { allowsDeletions } rules(first: 100) { pageInfo { hasNextPage } nodes { type } } }
    base: pullRequests(states: OPEN, baseRefName: $branch, first: 20) { nodes { number } }
  }${withLinked ? `
  linked: repository(owner: $linkedOwner, name: $linkedName) { ${pulls} }` : ""}
}`;
}

/**
 * 全 GitHub の「自分に関わるもの」（いくつものリポジトリをまとめた検索。どのリポジトリのものかも読む。q は @shared/github/searchQuery の githubMineQueries）。
 * 作成・担当のバッジのために自分のログイン名を、答えから分からない役割（roles。変数の名前と答えの別名は役割の名前）は同じ頼みの中の別名の検索で
 * 当たるものの URL だけを読む（役割ごとに頼みを分けると gh を動かす回数が役割の数だけ増えるため）
 */
export function mineSearchQuery(roles: readonly string[]): string {
  const vars = roles.map((role) => `, $${role}: String!`).join("");
  const searches = roles.map((role) => `${role}: search(query: $${role}, type: ISSUE_ADVANCED, first: $first) { nodes { ... on Issue { url } ... on PullRequest { url } } }`);
  return `query($q: String!, $first: Int!${vars}) {
  viewer { login }
  search(query: $q, type: ISSUE_ADVANCED, first: $first) {
    pageInfo { hasNextPage endCursor }
    nodes { ${ITEM_FIELDS} ... on Issue { repository { nameWithOwner } } ... on PullRequest { repository { nameWithOwner } } }
  }
  ${searches.join("\n  ")}
}`;
}

/** 絞り込みの候補（ラベル・開いているマイルストーン・担当にできる人）と、使っているアカウント */
export const META_QUERY = `query($owner: String!, $name: String!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    labels(first: 100, orderBy: { field: NAME, direction: ASC }) { nodes { name color } }
    milestones(first: 50, states: OPEN, orderBy: { field: DUE_DATE, direction: ASC }) { nodes { title } }
    assignableUsers(first: 100) { nodes { ${USER} } }
  }
}`;

/** 使っているアカウント（連携の状態の確かめ） */
export const VIEWER_QUERY = `query { viewer { login } }`;

const ACTOR = `actor { ${USER} }`;

/** issue と PR に共通の出来事（timelineItems の itemTypes。issue と PR で型の名前は同じ） */
const COMMON_EVENT_TYPES = [
  "ISSUE_COMMENT",
  "LABELED_EVENT",
  "UNLABELED_EVENT",
  "ASSIGNED_EVENT",
  "UNASSIGNED_EVENT",
  "CLOSED_EVENT",
  "REOPENED_EVENT",
  "CROSS_REFERENCED_EVENT",
  "RENAMED_TITLE_EVENT",
  "MILESTONED_EVENT",
  "DEMILESTONED_EVENT",
];
const PR_EVENT_TYPES = [
  "PULL_REQUEST_REVIEW",
  "PULL_REQUEST_COMMIT",
  "MERGED_EVENT",
  "REVIEW_REQUESTED_EVENT",
  "HEAD_REF_FORCE_PUSHED_EVENT",
  "READY_FOR_REVIEW_EVENT",
  "CONVERT_TO_DRAFT_EVENT",
];

const EVENT_FIELDS = `
  __typename
  ... on IssueComment { id author { ${USER} } createdAt body bodyHTML url }
  ... on LabeledEvent { id ${ACTOR} createdAt label { name } }
  ... on UnlabeledEvent { id ${ACTOR} createdAt label { name } }
  ... on AssignedEvent { id ${ACTOR} createdAt assignee { ... on User { login } ... on Bot { login } ... on Mannequin { login } } }
  ... on UnassignedEvent { id ${ACTOR} createdAt assignee { ... on User { login } ... on Bot { login } ... on Mannequin { login } } }
  ... on ClosedEvent { id ${ACTOR} createdAt stateReason }
  ... on ReopenedEvent { id ${ACTOR} createdAt }
  ... on CrossReferencedEvent { id ${ACTOR} createdAt source { ... on Issue { number title } ... on PullRequest { number title } } }
  ... on RenamedTitleEvent { id ${ACTOR} createdAt previousTitle currentTitle }
  ... on MilestonedEvent { id ${ACTOR} createdAt milestoneTitle }
  ... on DemilestonedEvent { id ${ACTOR} createdAt milestoneTitle }`;

const PR_EVENT_FIELDS = `
  ... on PullRequestReview { id author { ${USER} } createdAt state body bodyHTML }
  ... on PullRequestCommit { id commit { oid messageHeadline committedDate author { name user { ${USER} } } } }
  ... on MergedEvent { id ${ACTOR} createdAt mergeRefName commit { abbreviatedOid } }
  ... on ReviewRequestedEvent { id ${ACTOR} createdAt requestedReviewer { ... on User { login } ... on Team { name } ... on Bot { login } } }
  ... on HeadRefForcePushedEvent { id ${ACTOR} createdAt }
  ... on ReadyForReviewEvent { id ${ACTOR} createdAt }
  ... on ConvertToDraftEvent { id ${ACTOR} createdAt }`;

/** 自分にできること（閉じる・開き直す・ラベル） */
const VIEWER_CAN = "viewerCanClose viewerCanReopen viewerCanLabel";

/** 出来事を読む 1 回の数（3 回まで続きを読む） */
const TIMELINE_PAGE = 100;
export const TIMELINE_MAX_PAGES = 3;

const timeline = (types: string[], fields: string) =>
  `timelineItems(first: ${TIMELINE_PAGE}, after: $after, itemTypes: [${types.join(", ")}]) { pageInfo { hasNextPage endCursor } nodes { ${fields} } }`;

/** issue か PR の中身（番号から。PR は行のスレッドとチェックも） */
export const DETAIL_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerPermission
    issueOrPullRequest(number: $number) {
      ${ITEM_FIELDS}
      ... on Issue { body bodyHTML ${VIEWER_CAN} ${timeline(COMMON_EVENT_TYPES, EVENT_FIELDS)}
        closedByPullRequestsReferences(first: 10, includeClosedPrs: true) { nodes { number title state isDraft } } }
      ... on PullRequest {
        body bodyHTML ${VIEWER_CAN} additions deletions changedFiles mergeable mergeStateStatus headRefOid headRepositoryOwner { login }
        latestOpinionatedReviews(first: 100) { nodes { state } }
        ${timeline([...COMMON_EVENT_TYPES, ...PR_EVENT_TYPES], EVENT_FIELDS + PR_EVENT_FIELDS)}
        reviewThreads(first: 100) { nodes { id path line originalLine diffSide isResolved isOutdated viewerCanReply viewerCanResolve viewerCanUnresolve
          comments(first: 50) { nodes { id author { ${USER} } createdAt body bodyHTML diffHunk url pullRequestReview { id } } } } }
        statusCommits: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes {
          __typename
          ... on CheckRun { databaseId name status conclusion detailsUrl title startedAt completedAt checkSuite { workflowRun { databaseId workflow { name } } } }
          ... on StatusContext { context state targetUrl description } } } } } } }
      }
    }
  }
}`;

/** 中身の出来事の続き（2 回目から。timeline だけを読む） */
export const TIMELINE_MORE_QUERY = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { ${timeline(COMMON_EVENT_TYPES, EVENT_FIELDS)} }
      ... on PullRequest { ${timeline([...COMMON_EVENT_TYPES, ...PR_EVENT_TYPES], EVENT_FIELDS + PR_EVENT_FIELDS)} }
    }
  }
}`;

/** 行のスレッドに返信する（返信・解決は人がする） */
export const THREAD_REPLY_MUTATION = `mutation($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { id } }
}`;

/** 行のスレッドを解決済みにする / 戻す */
export const RESOLVE_THREAD_MUTATION = `mutation($thread: ID!) { resolveReviewThread(input: { threadId: $thread }) { thread { isResolved } } }`;
export const UNRESOLVE_THREAD_MUTATION = `mutation($thread: ID!) { unresolveReviewThread(input: { threadId: $thread }) { thread { isResolved } } }`;
