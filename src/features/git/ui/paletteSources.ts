// git が ⌘K に出す探す対象: コミット・ブランチ（画面の中の仲間。初めは ON。並びはファイルの下。行は ./paletteSource.tsx）
import type { PaletteViewSource } from "@/features/palette/ui";
import { useBranchSection, useCommitSection } from "./paletteSource";

/** コミットは打った言葉でコアに聞く（題・本文・番号。照合は ⌘K と同じ） */
export const commitPaletteSource: PaletteViewSource = { id: "commits", label: "コミット", order: 110, byDefault: true, useSection: useCommitSection };

/** ブランチは一覧を読んで ⌘K が照合する */
export const branchPaletteSource: PaletteViewSource = { id: "branches", label: "ブランチ", order: 120, byDefault: true, useSection: useBranchSection };
