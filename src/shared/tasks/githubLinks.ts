// タスクに紐づける GitHub PR・Issue の型と URL 正規化・重複判定のキー（純粋な関数）
import { GITHUB_HOSTS, githubWebOrigin, isGitHubHost, normalizeGitHubHost } from "@shared/foundation/codeHost";
import type { GitHubItemSummary } from "@shared/github/types";

/** 紐づける GitHub 項目の種類 */
export const TASK_GITHUB_LINK_KINDS = ["pr", "issue"] as const;
export type TaskGitHubLinkKind = (typeof TASK_GITHUB_LINK_KINDS)[number];
export const TASK_GITHUB_LINK_KIND_LABELS: Record<TaskGitHubLinkKind, string> = {
  pr: "PR",
  issue: "Issue",
};

/** タスクに紐づけた GitHub の PR・Issue 1 件 */
export interface TaskGitHubLink {
  id: number;
  host: string;
  /** 「持ち主/名前」 */
  repo: string;
  kind: TaskGitHubLinkKind;
  number: number;
  /** 正規化した保存 URL（Kickoff 内で開けない場合の開き先） */
  url: string;
  created_at: string;
}

/** 紐づけ 1 件の GitHub の状態（タスクの「GitHub」欄と、AI に渡すタスクの文） */
export interface TaskGitHubLinkState {
  /** 紐づけの ID */
  id: number;
  /** PR・Issue の要約（いま聞けたもの。いま聞けなければ最後に確認したもの。ない・見られない・一度も取れていなければ null） */
  item: GitHubItemSummary | null;
  /** いま聞けなかった・ない理由（いま聞けたら null。item があれば、それは最後に確認したもの） */
  problem: string | null;
}

/** タスクの「GitHub」欄の状態（並びは紐づけと同じ。linked はプロジェクトの連携先 = Kickoff の GitHub の画面で開けるリポジトリ。なければ null） */
export interface TaskGitHubStates {
  states: TaskGitHubLinkState[];
  linked: { host: string; repo: string } | null;
}

/** 紐づけた PR・Issue の状態を取れないときの言葉（タスクの「GitHub」欄と、AI に渡すタスクの文で同じ） */
export const TASK_GITHUB_UNAVAILABLE = "状態を取れません";
/** いま GitHub に聞けないので、最後に確認したものを出しているときの言葉 */
export const TASK_GITHUB_STALE = "最後に確認した状態";

/** GitHub の PR・Issue を紐づける本文 */
export interface NewGitHubLinkBody {
  url: string;
}

/** URL を解析・正規化した結果 */
export interface ParsedTaskGitHubUrl {
  host: string;
  repo: string;
  /** 大文字・小文字を区別しない重複判定キー */
  repo_key: string;
  kind: TaskGitHubLinkKind;
  number: number;
  url: string;
}

export type ParseTaskGitHubUrlResult = { ok: true; value: ParsedTaskGitHubUrl } | { ok: false; error: string };

const ITEM_PATH = /^\/([^/?#]+)\/([^/?#]+)\/(pull|issues)\/(\d+)(?:\/.*)?$/i;

/**
 * GitHub の PR・Issue URL を解析して正規化する。
 * 対象ホストは allowedHosts（既定は GITHUB_HOSTS）。`pull/42` と `pull/42/files` のような表記ゆれは同じ項目に正規化する
 */
export function parseTaskGitHubUrl(raw: string, allowedHosts: readonly string[] = GITHUB_HOSTS): ParseTaskGitHubUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "GitHub の PR または Issue の URL を入力してください" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "正しい URL の形式で入力してください（例: https://github.com/owner/repo/pull/42）" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "https:// で始まる GitHub の URL を入力してください" };
  }
  if (parsed.port !== "") {
    return { ok: false, error: "ポート番号付きの URL は指定できません" };
  }
  const host = normalizeGitHubHost(parsed.hostname);
  if (!isGitHubHost(host, allowedHosts)) {
    return { ok: false, error: `対象外のホストです（${allowedHosts.join("・")} の PR・Issue URL を入力してください）` };
  }
  const m = ITEM_PATH.exec(parsed.pathname);
  if (!m) {
    return { ok: false, error: "GitHub の PR または Issue の URL（/pull/番号 または /issues/番号）を入力してください" };
  }
  const number = Number(m[4]);
  if (!Number.isSafeInteger(number) || number <= 0) {
    return { ok: false, error: "PR・Issue の番号が正しくありません" };
  }
  const owner = m[1]!;
  const name = m[2]!;
  const repo = `${owner}/${name}`;
  const kind: TaskGitHubLinkKind = m[3]!.toLowerCase() === "pull" ? "pr" : "issue";
  const segment = kind === "pr" ? "pull" : "issues";
  return {
    ok: true,
    value: {
      host,
      repo,
      repo_key: repo.toLowerCase(),
      kind,
      number,
      url: `${githubWebOrigin(host)}/${repo}/${segment}/${number}`,
    },
  };
}

/** 表示用の短い呼び名（「PR owner/repo#42」「Issue owner/repo#15」） */
export const taskGitHubLinkLabel = (link: Pick<TaskGitHubLink, "kind" | "repo" | "number">): string =>
  `${TASK_GITHUB_LINK_KIND_LABELS[link.kind]} ${link.repo}#${link.number}`;
