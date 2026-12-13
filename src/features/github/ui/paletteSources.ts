// github が ⌘K に出す探す対象: PR・Issue・CI の実行（どれも画面の中の仲間・初めは OFF。並びは DB の接続とブラウザのタブの間。
// 行は ./githubItemPaletteSource.tsx・./ci/ciRunPaletteSource.tsx）と、AI の open_tool_view で開く issue・PR・CI の実行
import type { PaletteViewSource } from "@/features/palette/ui";
import { defineAiToolViewItem } from "@/features/chat/ui";
import { openViewFromPalette } from "@/features/projects/ui";
import { selectCiRun } from "./ci/ciLinks";
import { useCiRunSection } from "./ci/ciRunPaletteSource";
import { useIssueSection, usePullSection } from "./githubItemPaletteSource";
import { ciRunRecentRef, githubItemRecentRef } from "./githubPaletteModel";
import { selectGitHubItem } from "./openGitHubItem";
import { ciView, githubView } from "./projectViews";

export const githubPaletteSources: readonly PaletteViewSource[] = [
  { id: "pulls", label: "PR", order: 150, byDefault: false, useSection: usePullSection },
  { id: "issues", label: "Issue", order: 160, byDefault: false, useSection: useIssueSection },
  { id: "ciRuns", label: "CI の実行", order: 170, byDefault: false, useSection: useCiRunSection },
];

/** AI の open_tool_view で開く issue・PR（⌘K の行の ↵ と同じく、選んでから「GitHub」を開く） */
export const githubItemAiItem = defineAiToolViewItem({
  kind: "github_item",
  open: (item, at) => {
    selectGitHubItem(at.projectId, { kind: item.item_kind, number: item.number });
    openViewFromPalette(at.projectId, githubView.id);
  },
  recent: (item, at) => githubItemRecentRef(at.projectId, { kind: item.item_kind, number: item.number }),
});

/** AI の open_tool_view で開く CI の実行（⌘K の行の ↵ と同じく、選んでから「CI」を開く） */
export const ciRunAiItem = defineAiToolViewItem({
  kind: "ci_run",
  open: (item, at) => {
    selectCiRun(at.projectId, item.run_id);
    openViewFromPalette(at.projectId, ciView.id);
  },
  recent: (item, at) => ciRunRecentRef(at.projectId, item.run_id),
});
