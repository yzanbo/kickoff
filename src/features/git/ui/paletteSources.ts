// git が ⌘K に出す探す対象: コミット・ブランチ（画面の中の仲間。初めは ON。並びはファイルの下。行は ./paletteSource.tsx）と、AI の open_tool_view で開くブランチ
import type { PaletteViewSource } from "@/features/palette/ui";
import { defineAiToolViewItem } from "@/features/chat/ui";
import { openViewFromPalette } from "@/features/projects/ui";
import { branchRecentRef } from "./gitPaletteModel";
import { useBranchSection, useCommitSection } from "./paletteSource";
import { historyView } from "./projectViews";

/** コミットは打った言葉でコアに聞く（題・本文・番号。照合は ⌘K と同じ） */
export const commitPaletteSource: PaletteViewSource = { id: "commits", label: "コミット", order: 110, byDefault: true, useSection: useCommitSection };

/** ブランチは一覧を読んで ⌘K が照合する */
export const branchPaletteSource: PaletteViewSource = { id: "branches", label: "ブランチ", order: 120, byDefault: true, useSection: useBranchSection };

/** AI の open_tool_view で開くブランチ（⌘K の行の ↵ と同じく「履歴」で選ぶ。作業場所は頼んだチャットの作業場所） */
export const branchAiItem = defineAiToolViewItem({
  kind: "branch",
  open: (item, at) => openViewFromPalette(at.projectId, historyView.id, { kind: "branch", name: item.name, ...(at.worktree ? { worktree: at.worktree } : {}) }),
  recent: (item, at) => branchRecentRef(at.projectId, item.name, at.worktree),
});
