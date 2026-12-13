// ⌘K の「CI の実行」の節: ツールバーのプロジェクトの連携先の GitHub Actions の実行（文で探す API がないので、Kickoff が最後に読んだものと、
// 新しいほうから頁で読んだものの中で照合する。当たる行が節に出したい数そろうまで、新しい CI_PALETTE_PAGES 頁まで読み足す）と、
// 最近開いたもの（⌘K で開いたもの。ID で引き直し、もうない実行は出さない）。この Mac のアプリの中だけ。
// ↵ はツールバーのアイコンと同じ所の「CI」でその実行を開き、⌘↵ は「CI」の画面だけの別ウィンドウで開く。登録は ../paletteSources.ts
import { CI_PALETTE_PAGE_SIZE, CI_PALETTE_PAGES, type CiRun } from "@shared/github/ciTypes";
import type { Project } from "@shared/projects/types";
import { useCursorPages, useQuery } from "@/foundation/ui/query";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { EMPTY_SECTION, matchedCount, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { NO_PROJECT_ID, recentRowParts, useToolPanelPlace, viewRowOpeners } from "@/features/projects/ui";
import { githubPaletteApi } from "@/features/github/ui/api/palette";
import { CheckStateIcon } from "@/features/github/ui/CheckStateIcon";
import { GITHUB_OFFLINE_NOTE, useLoadMoreWhileShort, useRecentLookupRows, type RecentLookup } from "@/features/github/ui/githubPaletteHooks";
import { CI_RUN_RECENT, ciPalettePage, ciRest, ciRunIdOfRecent, ciRunRecentRef, ciRunText, runsToMatch } from "@/features/github/ui/githubPaletteModel";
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

/** 最近開いた実行の引き直し方（プロジェクトごとに ID で引く） */
const RECENT_RUNS: RecentLookup<number, CiRun> = {
  recentKind: CI_RUN_RECENT,
  queryKey: ["ci-palette-recent-runs"],
  refOf: ciRunIdOfRecent,
  refText: (runId) => String(runId),
  lookup: (projectId, runIds) => githubPaletteApi.ciLookup(projectId, runIds).then((s) => s.runs),
  same: (run, runId) => run.id === runId,
  row: (project, run) => runRow(project, run, true),
};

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
  const more = useCursorPages(pages, (cursor) => githubPaletteApi.ciPage(id, Number(cursor)).then(ciPalettePage), sameRun);
  const { data: page, loading: paging, error: pageError } = pages;
  // 打っている間、当たる行が wanted に足りなければ次の頁を読む（言葉・広さ・最後に読んだものが変わったときも決め直す）
  useLoadMoreWhileShort(page, more, (p) => q !== "" && matchedCount(runsToMatch(p.items, seen?.runs ?? NO_RUNS).map(matchOnly), query) < wanted);
  const recentRows = useRecentLookupRows(RECENT_RUNS, on);
  if (!on) return EMPTY_SECTION;
  const rows = project && q !== "" ? runsToMatch(page?.items ?? NO_RUNS, seen?.runs ?? NO_RUNS).map((run) => runRow(project, run, false)) : [];
  const matched = rows.length > 0 ? matchedCount(rows, query) : 0;
  const rest = page && q !== "" ? ciRest(page, matched, wanted) : null;
  const note = pageError || more.moreError ? GITHUB_OFFLINE_NOTE : rest?.limited ? CI_LIMIT_NOTE : undefined;
  return {
    items: [...rows, ...recentRows],
    loading: (paging && q !== "") || more.loadingMore,
    ...(note ? { note } : {}),
    ...(rest?.unread === null ? { unread: null } : {}),
  };
}
