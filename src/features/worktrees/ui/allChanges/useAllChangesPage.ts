// 全変更の画面の状態と操作（欄の並び・数・開いている作業場所・つながるチャット・ワークツリーを消す・2 欄の出し方。欄の中は AllChangesSections、右は AllChangesDetail。描くのは AllChangesPage）
import type { WorkplaceChanges } from "@shared/worktrees/types";
import { isUserProject } from "@shared/projects/kinds";
import { baseName } from "@/foundation/ui/lib/format";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useListDetail } from "@/foundation/ui/kit/layout/useListDetail";
import { useChatsWithChildrenByProject } from "@/features/chat/ui";
import { useVisibleProjects } from "@/features/projects/ui";
import { confirmRemoveWorktree } from "@/features/worktrees/ui/removeWorktreeFlow";
import { storage } from "@/features/worktrees/ui/storage";
import { allChangesSelectedText, arrangeSections, chatsAt, isSelectedWorkplace, leftPlaceCount, liveSelection, parseAllChangesSelected, type AllChangesSelection } from "./allChangesModel";
import { useAllChanges } from "./useAllChanges";

/** 右の変更の画面に要る幅（左に変更の一覧、右に差分のタブを並べるので広め） */
const DETAIL_MIN_WIDTH = 560;

/** 全変更の画面の状態と操作（AllChangesPage が描く） */
export function useAllChangesPage() {
  // サイドバーと同じ並び（アーカイブしたものは入らない。タグの絞り込みはチャットの一覧のものなので当てない）。共通は Git の作業場所を持たないので外す
  const { active } = useVisibleProjects();
  const projects = active.filter(isUserProject);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const all = useAllChanges(projects.map((p) => p.id));
  const { shown, quiet } = arrangeSections(projects, all.counts);
  const [selectedText, setSelectedText] = useSetting(storage.settings.allSelected);
  // しまった・消したプロジェクトのもの、もうない作業場所は開かない
  const parsed = parseAllChangesSelected(selectedText);
  const selected = parsed && byId.has(parsed.projectId) ? liveSelection(parsed, all.counts) : null;
  const layout = useListDetail({ width: storage.settings.allListWidth, hidden: storage.settings.allListHidden, min: 280, keep: DETAIL_MIN_WIDTH, detailMin: DETAIL_MIN_WIDTH, hasSelection: !!selected });
  const select = (s: AllChangesSelection | null) => setSelectedText(s ? allChangesSelectedText(s) : "");
  const chatsByProject = useChatsWithChildrenByProject();

  /** ワークツリーを消す（右サイドバーの変更・履歴と同じ確かめ・控え・ゴミ箱から戻せる流れ）。開いていたら閉じ、そのプロジェクトをすぐ数え直す */
  const removeWorktree = (projectId: number, w: WorkplaceChanges): Promise<void> => {
    const path = w.worktree;
    if (path === null) return Promise.resolve();
    // try / catch の中の条件は React Compiler が最適化できないので、then の形で書く
    return confirmRemoveWorktree(projectId, { path, branch: w.branch }, w.branch ?? baseName(path)).then(
      (list) => {
        if (list === null) return;
        if (isSelectedWorkplace(selected, projectId, path)) select(null);
        all.recount(projectId, true);
      },
      (e: unknown) => {
        reportFailure("ワークツリーを消せませんでした")(e);
        all.recount(projectId, true);
      },
    );
  };

  return {
    projects,
    projectOf: (id: number) => byId.get(id),
    counts: all.counts,
    error: all.error,
    refreshing: all.refreshing,
    refresh: all.refresh,
    recount: all.recount,
    shown,
    quiet,
    leftCount: leftPlaceCount(all.counts.values()),
    counted: projects.every((p) => all.counts.has(p.id)),
    selected,
    select,
    /** その作業場所で動くチャット（子チャットも。最後に動いた順） */
    chatsOf: (projectId: number, worktree: string | null) => chatsAt(chatsByProject[projectId] ?? [], worktree),
    removeWorktree,
    layout,
  };
}

export type AllChangesPageState = ReturnType<typeof useAllChangesPage>;
