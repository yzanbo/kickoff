// ⌘K の「コミット」「ブランチ」の節: ツールバーのプロジェクトの、ツールパネルが見ている作業場所のコミット（題・本文・番号で探す。コアが照合して、
// よく合う順に返す）・手元のブランチと、最近開いたもの（⌘K・AI のツールで開いたもの。開いた作業場所で開き直す）。登録は ./paletteSources.ts。
// ↵ はツールバーのアイコンと同じ所のツールパネルの「履歴」で、そのコミット・ブランチを選んだ状態にし（checkout しない）、⌘↵ は「履歴」の画面だけの別ウィンドウ
import { GitBranch, GitCommitHorizontal } from "lucide-react";
import type { Project } from "@shared/projects/types";
import type { GitCommitHit } from "@shared/git/types";
import { useQuery } from "@/foundation/ui/query";
import { relativeTime } from "@/foundation/ui/lib/time";
import { workdirInput } from "@/foundation/ui/api/workdir";
import { EMPTY_ROWS, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { commitRequest, PlaceChip, recentRowParts, useToolPanelPlace, useToolViewRecents, viewRowOpeners, type ProjectRecent } from "@/features/projects/ui";
import { gitApi } from "./api";
import { branchRecentRef, branchRequest, commitRecentRef, commitSubjectGroups } from "./gitPaletteModel";
import { historyView } from "./projectViews";

/** 打つのが止まってからコアに聞くまでの時間（ms） */
const SEARCH_DELAY = 200;

/** コミットの 1 行（名前は題。番号でも当て、本文で当たったものは本文を低い手がかりに入れる） */
function commitRow(project: Project, hit: GitCommitHit, worktree: string | null, recent: boolean): PaletteItem {
  return {
    key: `commit:${project.id}:${worktree ?? ""}:${hit.hash}`,
    label: hit.subject,
    text: hit.subject,
    aliases: [hit.hash],
    hint: `${hit.hash.slice(0, 7)} · ${relativeTime(hit.date, { style: "ago" })}`,
    ...(hit.body ? { extras: [hit.body] } : {}),
    icon: <GitCommitHorizontal size={15} aria-hidden />,
    recent: commitRecentRef(project.id, hit.hash, worktree),
    ...viewRowOpeners(project, historyView.id, commitRequest(hit.hash, null, worktree)),
    ...(recent ? recentRowParts(project, worktree) : {}),
  };
}

/** ⌘K の「コミット」の節（enabled の間だけ、打った言葉でコアに聞く。届くまでは前の結果で探す） */
export function useCommitSection(enabled: boolean, query: string): PaletteSection {
  const place = useToolPanelPlace(enabled);
  const q = query.trim();
  const at = place && { projectId: place.project.id, worktree: place.worktree };
  // 結果の組は描くたびに作り直されるので、値だけを取り出して使う（節の値が毎回変わると ⌘K が描き直し続ける）
  const { data: found, loading } = useQuery(enabled && at && q ? ["git-commit-search", at.projectId, at.worktree, q] : null, () => gitApi("GET /api/projects/:projectId/git/commit-search", workdirInput(at!, { q })), {
    delay: SEARCH_DELAY,
    keepPrevious: true,
  });
  const recent = useRecentCommits(enabled);
  if (!enabled) return EMPTY_ROWS;
  const items = place && q && found ? found.commits.map((hit) => commitRow(place.project, hit, place.worktree, false)) : [];
  return {
    items,
    recentRows: recent,
    chip: place && <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: Boolean(q) && loading,
    ...(q && found?.truncated ? { note: "多いので途中まで" } : {}),
  };
}

/** 最近開いたコミットの行（題はプロジェクトと作業場所ごとにまとめて読む。もうないコミットは出さない） */
function useRecentCommits(enabled: boolean): PaletteItem[] {
  const recents = useToolViewRecents("commit", enabled);
  const groups = commitSubjectGroups(recents);
  const { data: subjects } = useQuery(enabled && groups.length > 0 ? ["git-commit-subjects", JSON.stringify(groups.map((g) => [g.project.id, g.worktree, g.hashes]))] : null, () =>
    Promise.all(
      groups.map((g) =>
        gitApi("GET /api/projects/:projectId/git/commit-subjects", workdirInput({ projectId: g.project.id, worktree: g.worktree }, { hashes: g.hashes.join(",") })).catch(() => []),
      ),
    ),
  );
  if (!enabled || !subjects) return [];
  return groups.flatMap((g, i) => (subjects[i] ?? []).map((hit) => commitRow(g.project, hit, g.worktree, true)));
}

/** ブランチの 1 行 */
function branchRow(project: Project, name: string, worktree: string | null, recent: boolean, note?: string): PaletteItem {
  return {
    key: `branch:${project.id}:${worktree ?? ""}:${name}`,
    label: name,
    text: name,
    hint: note ?? "",
    icon: <GitBranch size={15} aria-hidden />,
    recent: branchRecentRef(project.id, name, worktree),
    ...viewRowOpeners(project, historyView.id, branchRequest(name, worktree)),
    ...(recent ? recentRowParts(project, worktree) : {}),
  };
}

/**
 * ⌘K の「ブランチ」の節（手元のブランチ。enabled の間だけ、ツールパネルの作業場所のブランチの名前といまのブランチかを読む。
 * 履歴の左の一覧（git/refs）は追いかけている先との差・リモート・退避まで読むので使わない）
 */
export function useBranchSection(enabled: boolean): PaletteSection {
  const place = useToolPanelPlace(enabled);
  const at = place && { projectId: place.project.id, worktree: place.worktree };
  const { data: found, loading } = useQuery(enabled && at ? ["git-palette-branches", at.projectId, at.worktree] : null, () => gitApi("GET /api/projects/:projectId/git/branch-names", workdirInput(at!)), {
    keepPrevious: true,
  });
  const recents = useToolViewRecents("branch", enabled);
  if (!enabled) return EMPTY_ROWS;
  const branches = place && found ? found : [];
  const items = place ? branches.map((b) => branchRow(place.project, b.name, place.worktree, false, b.current ? "いまのブランチ" : undefined)) : [];
  // いま探している作業場所のブランチは、一覧にないもの（消したブランチ）を除く（ほかの作業場所の一覧は読まないので確かめない）
  const names = new Set(branches.map((b) => b.name));
  const here = ({ entry, project }: ProjectRecent) => place !== null && found !== undefined && project.id === place.project.id && (entry.worktree ?? null) === place.worktree;
  const recentRows = recents.flatMap((r) => (!here(r) || names.has(r.entry.id) ? [branchRow(r.project, r.entry.id, r.entry.worktree ?? null, true)] : []));
  return {
    items,
    recentRows,
    chip: place && <PlaceChip projectId={place.project.id} worktree={place.worktree} />,
    loading: Boolean(place) && loading && !found,
  };
}
