// ⌘K の「PR」「Issue」の節: ツールバーのプロジェクトの連携先の issue・PR（Kickoff が最後に読んだものをすぐ照合し、打つのが止まってから GitHub の検索で
// 見つけたものを下に足す。ネットがなければ読んだものだけ）と、最近開いたもの（⌘K で開いたもの。番号で引き直し、もうないものは出さない）。この Mac のアプリの中だけ。
// ↵ はツールバーのアイコンと同じ所の「GitHub」でその issue・PR を開き、⌘↵ は「GitHub」の画面だけの別ウィンドウで開く。登録は ./paletteSources.ts
import type { GitHubKind } from "@shared/chat/types";
import type { GitHubItem } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import { useCursorPages, useQuery } from "@/foundation/ui/query";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { EMPTY_SECTION, matchedCount, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { NO_PROJECT_ID, recentRowParts, useToolPanelPlace, viewRowOpeners } from "@/features/projects/ui";
import { githubPaletteApi } from "./api/palette";
import type { GitHubItemRef } from "./githubLinks";
import { GITHUB_OFFLINE_NOTE, useGitHubSeen, useLoadMoreWhileShort, useRecentLookupRows, type RecentLookup } from "./githubPaletteHooks";
import { GITHUB_ITEM_RECENT, GITHUB_SEARCH_LIMIT, githubItemOfRecent, githubItemRecentRef, githubItemText, searchRest } from "./githubPaletteModel";
import { GitHubStateIcon } from "./GitHubStateIcon";
import { openGitHubItem } from "./openGitHubItem";
import { githubView } from "./projectViews";

/** 打つのが止まってから GitHub の検索に聞くまでの時間（GitHub の検索は回数の上限が厳しいので、打つたびには聞かない） */
const FIND_DELAY_MS = 400;

/** 同じ issue・PR か（種類と番号で比べる） */
const sameItem = (a: GitHubItemRef, b: GitHubItemRef) => a.kind === b.kind && a.number === b.number;

/** issue・PR の 1 行（found は GitHub の検索で見つけた行で、照合した行の下に届いた順で足す。recent は最近開いたものにだけ出す行） */
function itemRow(project: Project, item: GitHubItem, how: "seen" | "found" | "recent"): PaletteItem {
  const ref = { kind: item.kind, number: item.number };
  // 選んでから画面を開く（開いているものは設定で共有するので、↵ も ⌘↵ も同じ選び方）
  const { run, openInWindow } = viewRowOpeners(project, githubView.id);
  return {
    key: `githubItem:${project.id}:${item.kind}:${item.number}`,
    label: item.title,
    ...githubItemText(item),
    icon: <GitHubStateIcon item={item} />,
    recent: githubItemRecentRef(project.id, item),
    run: () => openGitHubItem(project.id, ref, run),
    openInWindow: openInWindow && (() => openGitHubItem(project.id, ref, openInWindow)),
    ...(how === "found" ? { foundOutside: true } : {}),
    ...(how === "recent" ? recentRowParts(project) : {}),
  };
}

/** 最近開いたその種類の issue・PR の引き直し方（プロジェクトごとに番号で引く） */
const recentItems = (kind: GitHubKind): RecentLookup<GitHubItemRef, GitHubItem> => ({
  recentKind: GITHUB_ITEM_RECENT,
  queryKey: ["github-palette-recent-items", kind],
  refOf: (entry) => {
    const ref = githubItemOfRecent(entry);
    return ref?.kind === kind ? ref : null;
  },
  refText: (ref) => String(ref.number),
  lookup: (projectId, refs) => githubPaletteApi.lookup(projectId, refs).then((l) => l.items),
  same: sameItem,
  row: (project, item) => itemRow(project, item, "recent"),
});
const RECENT_ITEMS: Record<GitHubKind, RecentLookup<GitHubItemRef, GitHubItem>> = { issue: recentItems("issue"), pr: recentItems("pr") };

/**
 * ⌘K の「PR」「Issue」の節（enabled の間だけ読む）。打ったら、最後に読んだものを照合した行の下に、GitHub の検索で見つけた行を足す
 * （wanted まで続きの頁を読み足す。GitHub の検索は 1,000 件まで）
 */
function useGitHubItemSection(kind: GitHubKind, enabled: boolean, query: string, wanted: number): PaletteSection {
  const on = enabled && inDesktopApp();
  const place = useToolPanelPlace();
  const project = on ? (place?.project ?? null) : null;
  const id = project?.id ?? NO_PROJECT_ID;
  const seen = useGitHubSeen(project?.id);
  const q = query.trim();
  const found = useQuery(project && seen?.repo && q !== "" ? ["github-palette-find", id, kind, q] : null, () => githubPaletteApi.find(id, kind, q), { delay: FIND_DELAY_MS });
  const more = useCursorPages(found, (cursor) => githubPaletteApi.find(id, kind, q, cursor), sameItem);
  const { data: page, loading: finding, error: findError } = found;
  // 検索の行はどれも当たるので、読んだ数が wanted（GitHub の検索の上限まで）に足りなければ続きを読む
  useLoadMoreWhileShort(page, more, (p) => p.items.length < Math.min(wanted, GITHUB_SEARCH_LIMIT));
  const recentRows = useRecentLookupRows(RECENT_ITEMS[kind], on);
  if (!on) return EMPTY_SECTION;
  const seenRows = project && q !== "" ? (seen?.items ?? []).filter((i) => i.kind === kind).map((i) => itemRow(project, i, "seen")) : [];
  const foundRows = project && q !== "" ? (page?.items ?? []).map((i) => itemRow(project, i, "found")) : [];
  const searched = [...seenRows, ...foundRows];
  const foundKeys = new Set(foundRows.map((row) => row.key));
  const rest = page ? searchRest(page, matchedCount(seenRows.filter((row) => !foundKeys.has(row.key)), query)) : null;
  const note = findError || more.moreError ? GITHUB_OFFLINE_NOTE : rest?.limited ? `GitHub の検索で読めるのは ${GITHUB_SEARCH_LIMIT.toLocaleString("ja-JP")} 件まで` : undefined;
  return {
    items: [...searched, ...recentRows],
    loading: finding || more.loadingMore,
    ...(note ? { note } : {}),
    ...(rest?.unread !== undefined ? { unread: rest.unread } : {}),
  };
}

export const usePullSection = (enabled: boolean, query: string, wanted: number): PaletteSection => useGitHubItemSection("pr", enabled, query, wanted);
export const useIssueSection = (enabled: boolean, query: string, wanted: number): PaletteSection => useGitHubItemSection("issue", enabled, query, wanted);
