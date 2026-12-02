// 全 GitHub の画面の状態と操作（見る種類・欄の並び・開いているもの・2 欄の出し方。欄の中は AllGitHubSections・AllCiSection。描くのは AllGitHubPage）
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useListDetail } from "@/foundation/ui/kit/layout/useListDetail";
import { useAllViewProjects, useAllViewSelection } from "@/features/projects/ui";
import { storage } from "@/features/github/ui/storage";
import { DETAIL_MIN_WIDTH } from "@/features/github/ui/GitHubTab";
import { allGitHubSections, allGitHubSelectedText, parseAllGitHubSelected } from "./allGitHubModel";

/** 全 GitHub の画面の状態と操作（AllGitHubPage が描く） */
export function useAllGitHubPage() {
  const [kind, setKind] = useSetting(storage.settings.allKind);
  // 共通は GitHub に連携しないので欄を作らない
  const { projects } = useAllViewProjects();
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const sections = allGitHubSections(kind, projects);
  // 開いているものは種類ごとに覚える（切り替えたら、その種類で開いていたものに戻る）。しまった・消したプロジェクトのものは開かない
  const [selected, select] = useAllViewSelection(storage.settings.allSelected(kind), { parse: (text) => parseAllGitHubSelected(kind, text), format: allGitHubSelectedText }, (s) => names.has(s.projectId));
  const layout = useListDetail({ width: storage.settings.allListWidth, hidden: storage.settings.allListHidden, min: 280, keep: 480, detailMin: DETAIL_MIN_WIDTH, hasSelection: !!selected });
  return { kind, setKind, projects, names, sections, selected, select, layout };
}

export type AllGitHubPageState = ReturnType<typeof useAllGitHubPage>;
