// AI に渡すタスクの GitHub 紐づけの行（指示に添えるタスクの文脈・read_task・edit_task の結果で同じ形。純粋な関数）。
// 文脈は前に届けた文と 1 字でも違うと丸ごと添え直すので、時刻と理由を入れない（いま聞けなければ最後に確認した状態のまま。取れなければ決まった文だけ）
import { githubItemStateOf, githubPrBranches } from "@shared/github/itemState";
import type { GitHubItemSummary } from "@shared/github/types";
import { TASK_GITHUB_STALE, TASK_GITHUB_UNAVAILABLE, taskGitHubLinkLabel, type TaskGitHubLink, type TaskGitHubLinkState } from "@shared/tasks/githubLinks";

/** 題名の長さの上限（文字数。文脈は送るたびに添えるので 1 行に収める） */
const TITLE_MAX = 80;

/** reasons = 聞けない・ない理由を添える（read_task と edit_task の結果。文脈では添えない） */
export interface GitHubLineOptions {
  reasons: boolean;
}

/** 状態とブランチ（「開いている・feat/x → main」。Issue は状態だけ。名前は GitHub の画面と同じ） */
export function githubStateText(item: GitHubItemSummary): string {
  const branches = githubPrBranches(item);
  return [githubItemStateOf(item).label, ...(branches ? [`${branches.head} → ${branches.base}`] : [])].join("・");
}

/** 1 行にして長さを限った題名（絵文字の途中で切らないよう文字で数える） */
function titleOf(title: string): string {
  const chars = Array.from(title.replace(/\s+/g, " ").trim());
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join("")}…` : chars.join("");
}

/**
 * 紐づけ 1 件（「ID 12 PR owner/app#42「題名」: 開いている・feat/x → main」）。取れなければ「ID 12 PR owner/app#42: 状態を取れません」。
 * state がなければ（聞いていない）種類・リポジトリ・番号だけ
 */
export function githubLinkLine(link: TaskGitHubLink, state: TaskGitHubLinkState | undefined, { reasons }: GitHubLineOptions): string {
  const head = `ID ${link.id} ${taskGitHubLinkLabel(link)}`;
  if (!state) return head;
  const why = reasons ? state.problem : null;
  if (!state.item) return `${head}: ${TASK_GITHUB_UNAVAILABLE}${why ? `（${why}）` : ""}`;
  return `${head}「${titleOf(state.item.title)}」: ${githubStateText(state.item)}${why ? `（${TASK_GITHUB_STALE}。${why}）` : ""}`;
}

/** 紐づけの行（なければ空。states は紐づけの ID で引く） */
export function githubLinkLines(links: readonly TaskGitHubLink[], states: readonly TaskGitHubLinkState[] | undefined, options: GitHubLineOptions): string[] {
  if (links.length === 0) return [];
  return ["- GitHub:", ...links.map((l) => `  - ${githubLinkLine(l, states?.find((s) => s.id === l.id), options)}`)];
}
