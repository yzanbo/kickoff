// github が ⌘K に出す探す対象: PR・Issue・CI の実行（どれも画面の中の仲間・初めは OFF。並びは DB の接続とブラウザのタブの間。
// 行は ./githubItemPaletteSource.tsx・./ci/ciRunPaletteSource.tsx）
import type { PaletteViewSource } from "@/features/palette/ui";
import { useCiRunSection } from "./ci/ciRunPaletteSource";
import { useIssueSection, usePullSection } from "./githubItemPaletteSource";

export const githubPaletteSources: readonly PaletteViewSource[] = [
  { id: "pulls", label: "PR", order: 150, byDefault: false, useSection: usePullSection },
  { id: "issues", label: "Issue", order: 160, byDefault: false, useSection: useIssueSection },
  { id: "ciRuns", label: "CI の実行", order: 170, byDefault: false, useSection: useCiRunSection },
];
