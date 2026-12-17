// issue・PR の状態とブランチの見せ方を 1 つにする（GitHub の画面の印・タスクの「GitHub」欄・AI に渡すタスクの文が同じ名前と色の種類を読む。純粋。テストは itemState.test.ts）
import { PR_STATE_LABELS, prStateOf, type PrState } from "@shared/git/prState";
import type { GitHubItem } from "./types";

/** issue の状態（閉じたものは閉じ方で分ける） */
export const ISSUE_STATES = ["open", "completed", "not_planned", "duplicate"] as const;
export type IssueState = (typeof ISSUE_STATES)[number];
export const ISSUE_STATE_LABELS: Record<IssueState, string> = {
  open: "開いている",
  completed: "完了して閉じた",
  not_planned: "やらないことにして閉じた",
  duplicate: "重複として閉じた",
};

/** issue の状態を決める（閉じ方が分からない・知らない閉じ方は、完了として閉じたものにする） */
export function issueStateOf(state: GitHubItem["state"], reason: string | null): IssueState {
  if (state === "open") return "open";
  return reason === "not_planned" || reason === "duplicate" ? reason : "completed";
}

/** 状態の印の色の種類（data-pr-state の値。色の表は styles/types/state-colors.css） */
export type GitHubStateTone = "open" | "done" | "skipped" | "merged" | "closed" | "draft";

const ISSUE_STATE_TONES: Record<IssueState, GitHubStateTone> = { open: "open", completed: "done", not_planned: "skipped", duplicate: "skipped" };

/** 種類ごとの状態（印の形は画面が種類と状態から選ぶ） */
export type GitHubItemStateKey = { kind: "issue"; state: IssueState } | { kind: "pr"; state: PrState };

/** issue・PR の状態の名前と色の種類（PR の下書きは開いているもののうちだけ。prStateOf） */
export function githubItemStateOf(item: Pick<GitHubItem, "kind" | "state" | "state_reason" | "is_draft">): { key: GitHubItemStateKey; tone: GitHubStateTone; label: string } {
  if (item.kind === "issue") {
    const state = issueStateOf(item.state, item.state_reason);
    return { key: { kind: "issue", state }, tone: ISSUE_STATE_TONES[state], label: ISSUE_STATE_LABELS[state] };
  }
  const state = prStateOf(item.state, item.is_draft);
  return { key: { kind: "pr", state }, tone: state, label: PR_STATE_LABELS[state] };
}

/**
 * PR のブランチの元とマージ先（GitHub の画面の中身の見出し・タスクの「GitHub」欄・AI に渡すタスクの文）。フォークの PR の元は「持ち主:ブランチ」
 * （持ち主は PR の URL のリポジトリの持ち主と、大文字・小文字を区別せずに比べる）。issue・ブランチが分からなければ null
 */
export function githubPrBranches(pr: { url: string; head_ref: string | null; base_ref: string | null; head_owner: string | null }): { head: string; base: string } | null {
  if (!pr.head_ref || !pr.base_ref) return null;
  const owner = (new URL(pr.url, "https://github.com").pathname.split("/")[1] ?? "").toLowerCase();
  const head = pr.head_owner && pr.head_owner.toLowerCase() !== owner ? `${pr.head_owner}:${pr.head_ref}` : pr.head_ref;
  return { head, base: pr.base_ref };
}
