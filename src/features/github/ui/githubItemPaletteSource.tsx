// ⌘K の「PR」「Issue」の節: ツールバーのプロジェクトの連携先の issue・PR（Kickoff が最後に読んだものをすぐ照合し、打つのが止まってから GitHub の検索で
// 見つけたものを下に足す。ネットがなければ読んだものだけ）と、最近開いたもの（⌘K で開いたもの。番号で引き直し、もうないものは出さない）。この Mac のアプリの中だけ。
// ↵ はツールバーのアイコンと同じ所の「GitHub」でその issue・PR を開き、⌘↵ は「GitHub」の画面だけの別ウィンドウで開く。登録は ./paletteSources.ts
import { useEffect, useEffectEvent } from "react";
import type { GitHubKind } from "@shared/chat/types";
import type { GitHubItem } from "@shared/github/types";
import type { Project } from "@shared/projects/types";
import { useCursorPages, useQuery } from "@/foundation/ui/query";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { EMPTY_SECTION, matchedCount, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { NO_PROJECT_ID, recentProjectIds, recentRowParts, useToolPanelPlace, useToolViewRecents, viewRowOpeners } from "@/features/projects/ui";
import { githubPaletteApi } from "./api/palette";
import { GITHUB_ITEM_RECENT, GITHUB_SEARCH_LIMIT, githubItemOfRecent, githubItemRecentRef, githubItemText, searchRest } from "./githubPaletteModel";
import { GitHubStateIcon } from "./GitHubStateIcon";
import { openGitHubItem } from "./openGitHubItem";
import { githubView } from "./projectViews";

/** 打つのが止まってから GitHub の検索に聞くまでの時間（GitHub の検索は回数の上限が厳しいので、打つたびには聞かない） */
const FIND_DELAY_MS = 400;
/** GitHub に聞けなかったときの見出しの右の注意 */
export const GITHUB_OFFLINE_NOTE = "GitHub に聞けないので、前に読んだものから";

const sameItem = (a: GitHubItem, b: GitHubItem) => a.kind === b.kind && a.number === b.number;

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

/** 最近開いたその種類の issue・PR（プロジェクトごとに番号で引く。引けなければそのプロジェクトのものは出さない） */
function useRecentItemRows(kind: GitHubKind, on: boolean): PaletteItem[] {
  const recents = useToolViewRecents(GITHUB_ITEM_RECENT, on);
  const refs = recents.flatMap(({ entry, project }) => {
    const ref = githubItemOfRecent(entry);
    return ref && ref.kind === kind ? [{ project, ref }] : [];
  });
  const ids = recentProjectIds(refs);
  const { data } = useQuery(
    refs.length > 0 ? ["github-palette-recent-items", kind, ...refs.map((r) => `${r.project.id}:${r.ref.number}`)] : null,
    () =>
      Promise.all(
        ids.map(async (id) => {
          const mine = refs.filter((r) => r.project.id === id).map((r) => r.ref);
          return [id, await githubPaletteApi.lookup(id, mine).then((l) => l.items, () => [])] as const;
        }),
      ),
    { keepPrevious: true },
  );
  const found = new Map(data ?? []);
  return refs.flatMap(({ project, ref }) => {
    const item = found.get(project.id)?.find((i) => i.kind === ref.kind && i.number === ref.number);
    return item ? [itemRow(project, item, "recent")] : [];
  });
}

/**
 * ⌘K の「PR」「Issue」の節（enabled の間だけ読む）。打ったら、最後に読んだものを照合した行の下に、GitHub の検索で見つけた行を足す
 * （wanted まで続きの頁を読み足す。GitHub の検索は 1,000 件まで）
 */
function useGitHubItemSection(kind: GitHubKind, enabled: boolean, query: string, wanted: number): PaletteSection {
  const on = enabled && inDesktopApp();
  const place = useToolPanelPlace();
  const project = on ? (place?.project ?? null) : null;
  const id = project?.id ?? NO_PROJECT_ID;
  const { data: seen } = useQuery(project ? ["github-palette-seen", id] : null, () => githubPaletteApi.seen(id));
  const q = query.trim();
  const found = useQuery(project && seen?.repo && q !== "" ? ["github-palette-find", id, kind, q] : null, () => githubPaletteApi.find(id, kind, q), { delay: FIND_DELAY_MS });
  const { loadingMore, moreError, loadMore } = useCursorPages(found, (cursor) => githubPaletteApi.find(id, kind, q, cursor), sameItem);
  const { data: page, loading: finding, error: findError } = found;
  const needMore = !!page?.cursor && page.items.length < Math.min(wanted, GITHUB_SEARCH_LIMIT) && !loadingMore && !moreError;
  // loadMore は描くたびに作り直されるので、effect の依存に入れない（入れると描くたびに effect が走る）
  const loadIfShort = useEffectEvent(() => {
    if (needMore) loadMore();
  });
  useEffect(() => loadIfShort(), [needMore, page]);
  const recentRows = useRecentItemRows(kind, on);
  if (!on) return EMPTY_SECTION;
  const seenRows = project && q !== "" ? (seen?.items ?? []).filter((i) => i.kind === kind).map((i) => itemRow(project, i, "seen")) : [];
  const foundRows = project && q !== "" ? (page?.items ?? []).map((i) => itemRow(project, i, "found")) : [];
  const searched = [...seenRows, ...foundRows];
  const foundKeys = new Set(foundRows.map((row) => row.key));
  const rest = page ? searchRest(page, matchedCount(seenRows.filter((row) => !foundKeys.has(row.key)), query)) : null;
  const note = findError || moreError ? GITHUB_OFFLINE_NOTE : rest?.limited ? `GitHub の検索で読めるのは ${GITHUB_SEARCH_LIMIT.toLocaleString("ja-JP")} 件まで` : undefined;
  return {
    items: [...searched, ...recentRows],
    loading: finding || loadingMore,
    ...(note ? { note } : {}),
    ...(rest?.unread !== undefined ? { unread: rest.unread } : {}),
  };
}

export const usePullSection = (enabled: boolean, query: string, wanted: number): PaletteSection => useGitHubItemSection("pr", enabled, query, wanted);
export const useIssueSection = (enabled: boolean, query: string, wanted: number): PaletteSection => useGitHubItemSection("issue", enabled, query, wanted);
