// ⌘K の「PR」「Issue」「CI の実行」の節の計算（純粋）: 最近開いたもので指す形と読み戻し・行の文（名前・ほかの言い方・手がかり）・照合する実行・
// 続きの数（GitHub の検索は 1,000 件まで・CI の実行は新しい CI_PALETTE_PAGES 頁まで読む）。行は ./githubItemPaletteSource.tsx・./ci/ciRunPaletteSource.tsx
import type { GitHubKind } from "@shared/chat/types";
import { uniqueBy } from "@shared/foundation/record";
import { CI_PALETTE_PAGE_SIZE, CI_PALETTE_PAGES, type CiRun, type CiRunPage } from "@shared/github/ciTypes";
import type { GitHubItem, GitHubItemPage } from "@shared/github/types";
import type { RecentRef } from "@/features/palette/ui";

/** 最近開いたものの種類（issue と PR は 1 つ。どちらかは id の中の種類で分ける） */
export const GITHUB_ITEM_RECENT = "githubItem";
export const CI_RUN_RECENT = "ciRun";

/** GitHub の検索が返す数の上限（それより先の頁はない） */
export const GITHUB_SEARCH_LIMIT = 1000;

/** 行の文（名前・ほかの言い方・右の薄い文・出さない手がかり） */
export interface PaletteRowText {
  text: string;
  aliases: string[];
  hint: string;
  extras: string[];
}

const present = (values: readonly (string | null | undefined)[]): string[] => values.filter((v): v is string => typeof v === "string" && v !== "");

/** 最近開いたもので issue・PR を指す形（id は種類と番号。作業場所によらない） */
export const githubItemRecentRef = (projectId: number, item: Pick<GitHubItem, "kind" | "number">): RecentRef => ({
  kind: GITHUB_ITEM_RECENT,
  id: `${item.kind}:${item.number}`,
  projectId,
  worktree: null,
});

/** 最近開いたもので指した issue・PR（読めなければ null） */
export function githubItemOfRecent(ref: Pick<RecentRef, "id">): { kind: GitHubKind; number: number } | null {
  const m = /^(issue|pr):(\d{1,9})$/.exec(ref.id);
  return m ? { kind: m[1] === "pr" ? "pr" : "issue", number: Number(m[2]) } : null;
}

/** 最近開いたもので CI の実行を指す形（id は実行の ID） */
export const ciRunRecentRef = (projectId: number, runId: number): RecentRef => ({ kind: CI_RUN_RECENT, id: String(runId), projectId, worktree: null });

/** 最近開いたもので指した実行の ID（読めなければ null） */
export function ciRunIdOfRecent(ref: Pick<RecentRef, "id">): number | null {
  return /^\d{1,15}$/.test(ref.id) ? Number(ref.id) : null;
}

/** issue・PR の行の文（名前は題・#番号はほかの言い方。右は #番号と PR のブランチ。作った人・ラベルでも低く当てる） */
export const githubItemText = (item: GitHubItem): PaletteRowText => ({
  text: item.title,
  aliases: [`#${item.number}`],
  hint: present([`#${item.number}`, item.kind === "pr" ? item.head_ref : null]).join(" · "),
  extras: present([item.author?.login, ...item.labels.map((l) => l.name)]),
});

/** CI の実行の行の文（名前は実行の題・「ワークフロー #回」と #回はほかの言い方。右はワークフローと回・ブランチ。起こした人・きっかけ・コミットの頭でも低く当てる） */
export const ciRunText = (run: CiRun): PaletteRowText => ({
  text: run.title,
  aliases: [`${run.workflow} #${run.number}`, `#${run.number}`],
  hint: present([`${run.workflow} #${run.number}`, run.branch]).join(" · "),
  extras: present([run.actor, run.event, run.sha.slice(0, 7)]),
});

/** 照合する実行（読んだ頁を先に = 新しい実行が上。最後に読んだもののうち頁にないものを後ろに。同じ実行は頁のほう） */
export const runsToMatch = (pageRuns: readonly CiRun[], seenRuns: readonly CiRun[]): CiRun[] => uniqueBy([...pageRuns, ...seenRuns], (run) => run.id);

/**
 * GitHub の検索の続き: まだ読める数（unread。GitHub の検索は GITHUB_SEARCH_LIMIT 件まで。続きがなければ省く）と、
 * その上限で止まったか（limited。見出しの右にそう出す）。seenOnly は、前に読んだものから照合で当たったが、読んだ頁にはまだない行の数。
 * その多くは続きの頁にも出てくるので、続きから引く（引かないと、同じものを 2 回数えて上限より多い残りを出す）
 */
export function searchRest(page: Pick<GitHubItemPage, "total" | "cursor" | "items">, seenOnly = 0): { unread?: number; limited: boolean } {
  const reachable = Math.min(page.total, GITHUB_SEARCH_LIMIT);
  if (page.cursor !== null && page.items.length < reachable) return { unread: Math.max(0, reachable - page.items.length - seenOnly), limited: false };
  return { limited: page.total > GITHUB_SEARCH_LIMIT };
}

/** ⌘K が読む CI の実行の頁（cursor は次の頁の番号。新しい CI_PALETTE_PAGES 頁まで。total は GitHub にある実行の数） */
export interface CiPalettePage {
  items: CiRun[];
  cursor: string | null;
  total: number;
}

export function ciPalettePage(page: CiRunPage): CiPalettePage {
  const more = page.page < CI_PALETTE_PAGES && page.page * CI_PALETTE_PAGE_SIZE < page.total;
  return { items: page.runs, cursor: more ? String(page.page + 1) : null, total: page.total };
}

/**
 * CI の実行の続き（文で探す API がないので、読んだ分の中で照合する）: 次の頁があって、当たる行が節に出したい数（wanted）だけそろったら、
 * 数の分からない続き（unread: null）を出す。読む上限の頁で止まったら limited（見出しの右にそう出す）
 */
export function ciRest(page: Pick<CiPalettePage, "cursor" | "total">, matched: number, wanted: number): { unread?: null; limited: boolean } {
  if (page.cursor !== null) return matched >= wanted ? { unread: null, limited: false } : { limited: false };
  return { limited: page.total > CI_PALETTE_PAGES * CI_PALETTE_PAGE_SIZE };
}
