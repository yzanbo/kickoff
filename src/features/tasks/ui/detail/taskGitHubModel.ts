// タスク詳細の「GitHub」欄の計算（純粋な関数。テストは taskGitHubModel.test.ts）: 1 件の開き方と、行の中身（題名・状態・ブランチ・取れないときの言葉）
import { normalizeGitHubHost } from "@shared/foundation/codeHost";
import { githubItemStateOf, githubPrBranches } from "@shared/github/itemState";
import type { GitHubItemSummary } from "@shared/github/types";
import { TASK_GITHUB_STALE, TASK_GITHUB_UNAVAILABLE, type TaskGitHubLink, type TaskGitHubLinkState, type TaskGitHubStates } from "@shared/tasks/githubLinks";

export type GitHubLinkOpenMode = "kickoff" | "url";

/** 状態がまだ届いていない行の言葉 */
export const TASK_GITHUB_CHECKING = "GitHub に確かめています…";

/**
 * 紐づけた PR・Issue の開き方を決める。プロジェクトの連携先（linked）と同じホスト・リポジトリで、いま GitHub に聞けたものだけ Kickoff の GitHub で開き、
 * 別リポジトリ・聞けない・ない・まだ届いていないときは保存 URL を利用者の設定した開き方で開く
 */
export function githubLinkOpenMode(link: Pick<TaskGitHubLink, "host" | "repo">, linked: TaskGitHubStates["linked"] | undefined, state: TaskGitHubLinkState | undefined): GitHubLinkOpenMode {
  if (!linked || !state?.item || state.problem !== null) return "url";
  if (normalizeGitHubHost(linked.host) !== normalizeGitHubHost(link.host)) return "url";
  if (linked.repo.toLowerCase() !== link.repo.toLowerCase()) return "url";
  return "kickoff";
}

/** 1 件の行の中身 */
export interface GitHubLinkRowView {
  /** 要約（1 行目の題名と状態の印。取れていなければ null で、1 行目に種類・リポジトリ・番号を出す） */
  item: GitHubItemSummary | null;
  /** 2 行目の状態の名前（GitHub の画面と同じ「マージ済み」など。取れていなければ null） */
  stateLabel: string | null;
  /** PR のブランチの元とマージ先（Issue・取れていない・GitHub が答えなかったときは null） */
  branches: { head: string; base: string } | null;
  /** 添える言葉（取れない・最後に確認した状態・確かめている。なければ null）と、その理由（data-tip。なければ null） */
  note: string | null;
  noteTip: string | null;
}

/** 1 件の行（state = その紐づけの状態。まだ届いていなければ undefined で、checking なら確かめている。failure = 状態を読めなかった理由） */
export function githubLinkRowView(state: TaskGitHubLinkState | undefined, checking: boolean, failure: string | null): GitHubLinkRowView {
  const item = state?.item ?? null;
  if (!item) {
    const note = !state && checking ? TASK_GITHUB_CHECKING : TASK_GITHUB_UNAVAILABLE;
    return { item: null, stateLabel: null, branches: null, note, noteTip: state?.problem ?? (note === TASK_GITHUB_UNAVAILABLE ? failure : null) };
  }
  const note = state?.problem ? TASK_GITHUB_STALE : null;
  return { item, stateLabel: githubItemStateOf(item).label, branches: githubPrBranches(item), note, noteTip: state?.problem ?? null };
}
