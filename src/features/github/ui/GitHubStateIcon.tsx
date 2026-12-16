import "./GitHubStateIcon.css";
import { CircleCheck, CircleDot, CircleSlash, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, type LucideIcon } from "lucide-react";
import type { GitHubItem } from "@shared/github/types";
import { githubItemStateOf, type GitHubItemStateKey, type IssueState } from "@shared/github/itemState";
import type { PrState } from "@shared/git/prState";

const PR_STATE_ICONS: Record<PrState, LucideIcon> = { open: GitPullRequest, draft: GitPullRequestDraft, merged: GitMerge, closed: GitPullRequestClosed };
const ISSUE_STATE_ICONS: Record<IssueState, LucideIcon> = { open: CircleDot, completed: CircleCheck, not_planned: CircleSlash, duplicate: CircleSlash };

/** 種類と状態の印の形（名前と色の種類は @shared/github/itemState） */
const iconOf = (key: GitHubItemStateKey): LucideIcon => (key.kind === "issue" ? ISSUE_STATE_ICONS[key.state] : PR_STATE_ICONS[key.state]);

/** issue・PR の状態の印（一覧の行・中身の見出し・タスクの「GitHub」欄。色は data-pr-state） */
export function GitHubStateIcon({ item, size = 15 }: { item: Pick<GitHubItem, "kind" | "state" | "state_reason" | "is_draft">; size?: number }) {
  const { key, tone, label } = githubItemStateOf(item);
  const Icon = iconOf(key);
  return <Icon size={size} className="github-state" data-pr-state={tone} aria-label={label} data-tip={label} />;
}

/** 状態のバッジ（中身の見出し。印 ＋ 名前） */
export function GitHubStateChip({ item }: { item: Pick<GitHubItem, "kind" | "state" | "state_reason" | "is_draft"> }) {
  const { key, tone, label } = githubItemStateOf(item);
  const Icon = iconOf(key);
  return (
    <span className="github-state-chip tag" data-look="outline" data-pr-state={tone}>
      <Icon size={14} aria-hidden />
      {label}
    </span>
  );
}
