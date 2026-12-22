// GitHub のタブの種類: PR・Issue 1 件（githubItem）と CI の実行 1 件（ciRun）。タスク関連ウィンドウのように、一覧なしで 1 件ずつ並べる欄に開く。
// ui/contributes.ts が panelTabs に入れる
import { GitPullRequest, Workflow } from "lucide-react";
import { defineTabKind, type PanelTab } from "@/features/panel/ui";
import { CiRunPage, GitHubItemLead, GitHubItemPage } from "./tabPages";

type TabOf<K extends PanelTab["kind"]> = Extract<PanelTab, { kind: K }>;
export type GitHubItemTab = TabOf<"githubItem">;
export type CiRunTab = TabOf<"ciRun">;

/** PR・Issue のタブ（同じものは、その欄に 1 つ） */
export const githubItemTab = (item: Omit<GitHubItemTab, "key" | "kind">): GitHubItemTab => ({ key: `github:${item.projectId}:${item.itemKind}:${item.number}`, kind: "githubItem", ...item });

/** CI の実行のタブ（同じ実行は、その欄に 1 つ。ジョブはキーに入れない） */
export const ciRunTab = (run: Omit<CiRunTab, "key" | "kind">): CiRunTab => ({ key: `ci:${run.projectId}:${run.runId}`, kind: "ciRun", ...run });

const itemName = (t: Pick<GitHubItemTab, "itemKind" | "number">): string => `${t.itemKind === "pr" ? "PR" : "Issue"} #${t.number}`;

export const githubItemTabKind = defineTabKind<GitHubItemTab>({
  id: "githubItem",
  icon: GitPullRequest,
  Lead: GitHubItemLead,
  label: itemName,
  projectOf: (t) => t.projectId,
  // 見ていないタブの分まで GitHub に聞かない
  createWhen: "shown",
  Page: GitHubItemPage,
});

export const ciRunTabKind = defineTabKind<CiRunTab>({
  id: "ciRun",
  icon: Workflow,
  label: () => "CI の実行",
  hint: (t) => `CI の実行 ${t.runId}`,
  projectOf: (t) => t.projectId,
  createWhen: "shown",
  // 開いている実行のジョブを押したら、そのジョブを開く（同じジョブでも、閉じた・離れた所までスクロールしたあとなら開き直す）
  reopen: (t) => (t.jobId === undefined ? undefined : { kind: "ciRun", fields: { jobId: t.jobId, askedAt: Date.now() } }),
  Page: CiRunPage,
});
