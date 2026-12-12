// ⌘K の「コミット」「ブランチ」の節: ツールバーのプロジェクトの、ツールパネルが見ている作業場所のコミット（題・本文・番号で探す。コアが照合して、
// よく合う順に返す）・手元のブランチと、最近開いたもの（⌘K・AI のツールで開いたもの。開いた作業場所で開き直す）。登録は ./paletteSources.ts。
// ↵ はツールバーのアイコンと同じ所のツールパネルの「履歴」で、そのコミット・ブランチを選んだ状態にし（checkout しない）、⌘↵ は「履歴」の画面だけの別ウィンドウ
import { GitBranch, GitCommitHorizontal } from "lucide-react";
import type { Project } from "@shared/projects/types";
import type { GitCommitHit } from "@shared/git/types";
import { useQuery } from "@/foundation/ui/query";
import { relativeTime } from "@/foundation/ui/lib/time";
import { workdirInput } from "@/foundation/ui/api/workdir";
import type { PaletteItem, PaletteSection, RecentEntry } from "@/features/palette/ui";
import { openViewFromPalette, PlaceChip, ProjectMark, useProjects, useToolPanelPlace, useToolViewRecents, viewWindowOpener, type ToolViewOpenRequest } from "@/features/projects/ui";
import { gitApi } from "./api";
import { branchRecentRef, commitRecentRef, commitSubjectGroups, refNameOf } from "./gitPaletteModel";
import { historyView } from "./projectViews";

const EMPTY: PaletteSection = { items: [] };
/** 打つのが止まってからコアに聞くまでの時間（ms） */
const SEARCH_DELAY = 200;

/** 最近開いたものの行に添えるもの（プロジェクトの印と、ワークツリーならそのチップ） */
const recentParts = (project: Project, worktree: string | null): Partial<PaletteItem> => ({
  recentOnly: true,
  hintMark: <ProjectMark project={project} />,
  ...(worktree ? { chips: <PlaceChip projectId={project.id} worktree={worktree} /> } : {}),
});

/** 「履歴」で 1 件を選ぶ行の開き方（↵ はツールパネル、⌘↵ は画面だけの別ウィンドウ） */
const openParts = (project: Project, request: ToolViewOpenRequest): Pick<PaletteItem, "run" | "openInWindow"> => ({
  run: () => openViewFromPalette(project.id, historyView.id, request),
  openInWindow: viewWindowOpener(project, historyView.id, { request }),
});

/** コミットの 1 行（名前は題。番号でも当て、本文で当たったものは本文を低い手がかりに入れる） */
function commitRow(project: Project, hit: GitCommitHit, worktree: string | null, recent: boolean): PaletteItem {
  const request: ToolViewOpenRequest = { kind: "commit", commit: { hash: hit.hash, path: null, ...(worktree ? { worktree } : {}) } };
  return {
    key: `commit:${project.id}:${worktree ?? ""}:${hit.hash}`,
    label: hit.subject,
    text: hit.subject,
    aliases: [hit.hash],
    hint: `${hit.hash.slice(0, 7)} · ${relativeTime(hit.date, { style: "ago" })}`,
    ...(hit.body ? { extras: [hit.body] } : {}),
    icon: <GitCommitHorizontal size={15} aria-hidden />,
    recent: commitRecentRef(project.id, hit.hash, worktree),
    ...openParts(project, request),
    ...(recent ? recentParts(project, worktree) : {}),
  };
}

/** ⌘K の「コミット」の節（enabled の間だけ、打った言葉でコアに聞く。届くまでは前の結果で探す） */
export function useCommitSection(enabled: boolean, query: string): PaletteSection {
  const place = useToolPanelPlace();
  const q = query.trim();
  const at = place && { projectId: place.project.id, worktree: place.worktree };
  // 結果の組は描くたびに作り直されるので、値だけを取り出して使う（節の値が毎回変わると ⌘K が描き直し続ける）
  const { data: found, loading } = useQuery(enabled && at && q ? ["git-commit-search", at.projectId, at.worktree, q] : null, () => gitApi("GET /api/projects/:projectId/git/commit-search", workdirInput(at!, { q })), {
    delay: SEARCH_DELAY,
    keepPrevious: true,
  });
  const recent = useRecentCommits(enabled);
  if (!enabled) return EMPTY;
  const items = place && q && found ? found.commits.map((hit) => commitRow(place.project, hit, place.worktree, false)) : [];
  return {
    items: [...items, ...recent],
    chip: place && <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: Boolean(q) && loading,
    ...(q && found?.truncated ? { note: "多いので途中まで" } : {}),
  };
}

/** 最近開いたコミットの行（題はプロジェクトと作業場所ごとにまとめて読む。もうないコミットは出さない） */
function useRecentCommits(enabled: boolean): PaletteItem[] {
  const recents = useToolViewRecents("commit", enabled);
  const { projectsById } = useProjects();
  const groups = commitSubjectGroups(recents);
  const { data: subjects } = useQuery(enabled && groups.length > 0 ? ["git-commit-subjects", JSON.stringify(groups)] : null, () =>
    Promise.all(groups.map((g) => gitApi("GET /api/projects/:projectId/git/commit-subjects", workdirInput(g, { hashes: g.hashes.join(",") })).catch(() => []))),
  );
  if (!enabled || !subjects) return [];
  const rows: PaletteItem[] = [];
  groups.forEach((g, i) => {
    const project = projectsById.get(g.projectId);
    if (project) for (const hit of subjects[i] ?? []) rows.push(commitRow(project, hit, g.worktree, true));
  });
  return rows;
}

/** ブランチの 1 行 */
function branchRow(project: Project, name: string, worktree: string | null, recent: boolean, note?: string): PaletteItem {
  const request: ToolViewOpenRequest = { kind: "branch", name, ...(worktree ? { worktree } : {}) };
  return {
    key: `branch:${project.id}:${worktree ?? ""}:${name}`,
    label: name,
    text: name,
    hint: note ?? "",
    icon: <GitBranch size={15} aria-hidden />,
    recent: branchRecentRef(project.id, name, worktree),
    ...openParts(project, request),
    ...(recent ? recentParts(project, worktree) : {}),
  };
}

/** ⌘K の「ブランチ」の節（手元のブランチ。enabled の間だけ、ツールパネルの作業場所のブランチの一覧を読む） */
export function useBranchSection(enabled: boolean): PaletteSection {
  const place = useToolPanelPlace();
  const at = place && { projectId: place.project.id, worktree: place.worktree };
  const { data: refs, loading } = useQuery(enabled && at ? ["git-palette-refs", at.projectId, at.worktree] : null, () => gitApi("GET /api/projects/:projectId/git/refs", workdirInput(at!)), {
    keepPrevious: true,
  });
  const recents = useToolViewRecents("branch", enabled);
  const { projectsById } = useProjects();
  if (!enabled) return EMPTY;
  const branches = place && refs ? refs.branches : [];
  const items = place ? branches.map((b) => branchRow(place.project, b.name, place.worktree, false, b.current ? "いまのブランチ" : undefined)) : [];
  // いま探している作業場所のブランチは、一覧にないもの（消したブランチ）を除く（ほかの作業場所の一覧は読まないので確かめない）
  const names = new Set(branches.map((b) => b.name));
  const here = (e: RecentEntry) => place !== null && refs !== undefined && e.projectId === place.project.id && (e.worktree ?? null) === place.worktree;
  const recentRows = recents.flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    return project && (!here(e) || names.has(refNameOf(e))) ? [branchRow(project, refNameOf(e), e.worktree ?? null, true)] : [];
  });
  return {
    items: [...items, ...recentRows],
    chip: place && <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: Boolean(place) && loading && !refs,
  };
}
