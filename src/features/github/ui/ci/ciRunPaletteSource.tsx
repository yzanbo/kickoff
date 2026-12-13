// ⌘K の「CI の実行」の節: ツールバーのプロジェクトの連携先の GitHub Actions の実行（文で探す API がないので、Kickoff が最後に読んだものと、
// 新しいほうから頁で読んだものの中で照合する。当たる行が節に出したい数そろうまで、新しい CI_PALETTE_PAGES 頁まで読み足す）と、
// 最近開いたもの（⌘K で開いたもの。ID で引き直し、もうない実行は出さない）。この Mac のアプリの中だけ。
// ↵ はツールバーのアイコンと同じ所の「CI」でその実行を開き、⌘↵ は「CI」の画面だけの別ウィンドウで開く。登録は ../paletteSources.ts
import { useEffect, useEffectEvent } from "react";
import { CI_PALETTE_PAGE_SIZE, CI_PALETTE_PAGES, type CiRun } from "@shared/github/ciTypes";
import type { Project } from "@shared/projects/types";
import { useCursorPages, useQuery } from "@/foundation/ui/query";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { EMPTY_SECTION, matchedCount, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { NO_PROJECT_ID, recentProjectIds, recentRowParts, useToolPanelPlace, useToolViewRecents, viewRowOpeners } from "@/features/projects/ui";
import { githubPaletteApi } from "@/features/github/ui/api/palette";
import { CheckStateIcon } from "@/features/github/ui/CheckStateIcon";
import { GITHUB_OFFLINE_NOTE } from "@/features/github/ui/githubItemPaletteSource";
import { CI_RUN_RECENT, ciPalettePage, ciRest, ciRunIdOfRecent, ciRunRecentRef, ciRunText, uniqueRuns } from "@/features/github/ui/githubPaletteModel";
import { ciView } from "@/features/github/ui/projectViews";
import { openCiRun } from "./ciLinks";

/** 読む上限の頁で止まったときの見出しの右の注意 */
const CI_LIMIT_NOTE = `新しい ${(CI_PALETTE_PAGES * CI_PALETTE_PAGE_SIZE).toLocaleString("ja-JP")} 件の実行の中から`;

const NO_RUNS: readonly CiRun[] = [];

const sameRun = (a: CiRun, b: CiRun) => a.id === b.id;

/** 実行の 1 行（recent は最近開いたものにだけ出す行） */
function runRow(project: Project, run: CiRun, recent: boolean): PaletteItem {
  // 選んでから画面を開く（開いているものは設定で共有するので、↵ も ⌘↵ も同じ選び方）
  const { run: openHere, openInWindow } = viewRowOpeners(project, ciView.id);
  return {
    key: `ciRun:${project.id}:${run.id}`,
    label: run.title,
    ...ciRunText(run),
    icon: <CheckStateIcon ci state={run.state} size={15} />,
    recent: ciRunRecentRef(project.id, run.id),
    run: () => openCiRun(project.id, run.id, null, openHere),
    openInWindow: openInWindow && (() => openCiRun(project.id, run.id, null, openInWindow)),
    ...(recent ? recentRowParts(project) : {}),
  };
}

/** 最近開いた実行（プロジェクトごとに ID で引く。引けなければそのプロジェクトのものは出さない） */
function useRecentRunRows(on: boolean): PaletteItem[] {
  const recents = useToolViewRecents(CI_RUN_RECENT, on);
  const refs = recents.flatMap(({ entry, project }) => {
    const runId = ciRunIdOfRecent(entry);
    return runId !== null ? [{ project, runId }] : [];
  });
  const ids = recentProjectIds(refs);
  const { data } = useQuery(
    refs.length > 0 ? ["ci-palette-recent-runs", ...refs.map((r) => `${r.project.id}:${r.runId}`)] : null,
    () =>
      Promise.all(
        ids.map(async (id) => {
          const mine = refs.filter((r) => r.project.id === id).map((r) => r.runId);
          return [id, await githubPaletteApi.ciLookup(id, mine).then((s) => s.runs, () => [])] as const;
        }),
      ),
    { keepPrevious: true },
  );
  const found = new Map(data ?? []);
  return refs.flatMap(({ project, runId }) => {
    const run = found.get(project.id)?.find((r) => r.id === runId);
    return run ? [runRow(project, run, true)] : [];
  });
}

/** 照合する実行（読んだ頁を先に = 新しい実行が上。最後に読んだもののうち頁にないものを後ろに） */
const runsToMatch = (pageRuns: readonly CiRun[], seenRuns: readonly CiRun[]): CiRun[] => uniqueRuns([...pageRuns, ...seenRuns]);

/** 次の頁を読むかを決めるためだけの行（⌘K と同じ照合で数える。描かないので印・開く操作は持たない） */
const matchOnly = (run: CiRun): PaletteItem => ({ key: String(run.id), label: run.title, icon: null, ...ciRunText(run) });

/**
 * ⌘K の「CI の実行」の節（enabled の間だけ読む）。頁は打ち始めてから読み、⌘K を開いている間は打ち直しても読んだ分の中で照合する
 * （言葉を消して打ち直すと、1 頁目から読み直す）。当たる行が wanted に足りなければ次の頁を読み、そろって続きがあれば「すべて表示」を出す
 */
export function useCiRunSection(enabled: boolean, query: string, wanted: number): PaletteSection {
  const on = enabled && inDesktopApp();
  const place = useToolPanelPlace();
  const project = on ? (place?.project ?? null) : null;
  const id = project?.id ?? NO_PROJECT_ID;
  const { data: seen } = useQuery(project ? ["ci-palette-seen", id] : null, () => githubPaletteApi.ciSeen(id));
  const q = query.trim();
  const pages = useQuery(project && seen?.repo ? ["ci-palette-pages", id] : null, () => githubPaletteApi.ciPage(id, 1).then(ciPalettePage), { enabled: q !== "" });
  const { loadingMore, moreError, loadMore } = useCursorPages(pages, (cursor) => githubPaletteApi.ciPage(id, Number(cursor)).then(ciPalettePage), sameRun);
  const { data: page, loading: paging, error: pageError } = pages;
  // 当たる行が wanted に足りなければ次の頁を読む。読める間（canLoad）・頁・言葉・広さが変わったときに決める
  // （canLoad を依存に入れないと、頁が届いてから読み込み中が外れたときに決め直さず、続きを読むのが止まる。
  // 描く行は hook のあとで作る。ここで作ると描くたびに別の行になり、⌘K が節を受け直し続ける）
  const canLoad = q !== "" && !!page?.cursor && !loadingMore && !moreError;
  const loadIfShort = useEffectEvent(() => {
    if (canLoad && page && matchedCount(runsToMatch(page.items, seen?.runs ?? NO_RUNS).map(matchOnly), query) < wanted) loadMore();
  });
  useEffect(() => loadIfShort(), [canLoad, page, seen, query, wanted]);
  const recentRows = useRecentRunRows(on);
  if (!on) return EMPTY_SECTION;
  const rows = project && q !== "" ? runsToMatch(page?.items ?? NO_RUNS, seen?.runs ?? NO_RUNS).map((run) => runRow(project, run, false)) : [];
  const matched = rows.length > 0 ? matchedCount(rows, query) : 0;
  const rest = page && q !== "" ? ciRest(page, matched, wanted) : null;
  const note = pageError || moreError ? GITHUB_OFFLINE_NOTE : rest?.limited ? CI_LIMIT_NOTE : undefined;
  return {
    items: [...rows, ...recentRows],
    loading: (paging && q !== "") || loadingMore,
    ...(note ? { note } : {}),
    ...(rest?.unread === null ? { unread: null } : {}),
  };
}
