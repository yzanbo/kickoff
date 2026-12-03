// 全 GitHub の画面の上の切り替え（issue・PR・CI）。保存の宣言 storage.ts の allKind も読むので、同じフォルダの純粋な .ts に置く
export const ALL_GITHUB_KINDS = ["issue", "pr", "ci"] as const;
export type AllGitHubKind = (typeof ALL_GITHUB_KINDS)[number];
export const ALL_GITHUB_KIND_LABELS: Record<AllGitHubKind, string> = { issue: "issue", pr: "PR", ci: "CI" };
