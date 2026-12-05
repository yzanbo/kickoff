// GitHub の本文の中のリンクを Kickoff の中で開くかの見分け・本文の画像を読む先と、GitHub のページの URL（純粋関数）
import { GITHUB_DEFAULT_HOST, githubWebOrigin, normalizeGitHubHost } from "@shared/foundation/codeHost";
import { hasInvisibleChar } from "@shared/foundation/invisibleChars";
import { webUrlOf } from "@shared/foundation/linkTarget";
import { githubSearchQuery } from "@shared/github/searchQuery";
import { isFileOfRepo, repoFileOfUrl } from "@shared/github/repoImage";
import type { GitHubLink } from "@shared/chat/types";
import type { GitHubListFilter } from "@shared/github/types";

/** いま見ているリポジトリの issue・PR 1 つ（種類と番号） */
export type GitHubItemRef = Pick<GitHubLink, "kind" | "number">;

/** issue・PR の URL（https://ホスト/持ち主/名前/issues|pull/番号。後ろの /files・?…・#… は問わない） */
const ITEM_URL = /^https:\/\/([^/?#]+)\/([^/?#]+\/[^/?#]+)\/(issues|pull)\/(\d+)(?:[/?#].*)?$/i;

/**
 * リンク先が、いま見ているリポジトリ（host のホストの repo。「持ち主/名前」）の issue・PR なら、その種類と番号（Kickoff の GitHub の画面で開く）。
 * ほかのホスト・リポジトリ・issue / PR でないページ（コミット・ファイル・ユーザーなど）は null（外のブラウザで開く）
 */
export function githubItemRef(href: string, repo: string, host: string = GITHUB_DEFAULT_HOST): GitHubItemRef | null {
  const m = ITEM_URL.exec(href.trim());
  if (!m || !repo || normalizeGitHubHost(m[1]) !== normalizeGitHubHost(host) || m[2].toLowerCase() !== repo.toLowerCase()) return null;
  const number = Number(m[4]);
  if (!Number.isSafeInteger(number) || number <= 0) return null;
  return { kind: m[3].toLowerCase() === "pull" ? "pr" : "issue", number };
}

/** リポジトリの GitHub のページ（https://ホスト/持ち主/名前） */
export const githubRepoUrl = (host: string, repo: string) => `${githubWebOrigin(host)}/${repo}`;

/**
 * いまの一覧を GitHub で開く URL（issue は /issues、PR は /pulls に、同じ絞り込みの検索の文を q で渡す。
 * そのリポジトリのページなので、検索の文の頭の「repo:持ち主/名前」は外す）
 */
export function githubListUrl(host: string, repo: string, filter: GitHubListFilter): string {
  const q = githubSearchQuery(repo, filter).replace(/^repo:\S+\s*/, "");
  return `${githubRepoUrl(host, repo)}/${filter.kind === "pr" ? "pulls" : "issues"}?q=${encodeURIComponent(q)}`;
}

/** 本文を描くときの、いま見ている issue・PR のホスト・リポジトリ（「持ち主/名前」。分からなければ null）・プロジェクト・ページ */
export interface GitHubBodyPlace {
  host: string;
  repo: string | null;
  projectId: number | null;
  /** issue・PR のページの URL（html_url。本文の相対のリンクの基準。分からなければ null） */
  url: string | null;
}

/** スキームの付いた形（https:・mailto:・javascript: など） */
const HAS_SCHEME = /^[a-z][a-z\d+.-]*:/i;

/**
 * 本文の URL（リンクの href・画像の src）を、GitHub のページでブラウザが読むのと同じ形にする: 「/…」はホストの URL、
 * 「../blob/main/x.md」「../../pull/87」などの相対の形は、いま見ている issue・PR のページ（place.url）からの URL。
 * スキームの付いたもの・「//…」・「#…」はそのまま（行き先の判定は linkTargetOf）。基準が分からない相対の形もそのまま（リンクにならない）。
 * 空白・見えない文字を含む相対の形は読み直さない（URL として読むと改行などが黙って消え、linkTargetOf が断る形を通してしまう）
 */
export function githubBodyUrl(place: GitHubBodyPlace, value: string): string {
  if (value.startsWith("/") && !value.startsWith("//")) return githubWebOrigin(place.host) + value;
  if (value === "" || value.startsWith("#") || value.startsWith("//") || HAS_SCHEME.test(value) || /\s/.test(value) || hasInvisibleChar(value)) return value;
  const base = place.url ? webUrlOf(place.url) : null;
  if (!base) return value;
  try {
    return new URL(value, base).href;
  } catch {
    return value;
  }
}

/**
 * 本文の画像を読む先: 連携先のリポジトリの中のファイルを指すもの（非公開のリポジトリは鍵がないと読めない）はコアのルート
 * （GET /api/projects/:id/github/image。コアが gh api で取る）、ほかはそのまま（貼った画像は署名つきの URL で鍵なしで読める）
 */
export function githubImageSource(place: GitHubBodyPlace, url: string): string {
  const file = place.repo && place.projectId !== null ? repoFileOfUrl(url, place.host) : null;
  return file && place.repo && isFileOfRepo(file, place.repo) ? `/api/projects/${place.projectId}/github/image?url=${encodeURIComponent(url)}` : url;
}
