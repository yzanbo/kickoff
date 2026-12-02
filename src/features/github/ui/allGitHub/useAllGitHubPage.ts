// 全 GitHub の画面の状態と操作（見る種類・欄の並び・開いているもの・2 欄の出し方。欄の中は AllGitHubSections・AllCiSection。描くのは AllGitHubPage）
import { isUserProject } from "@shared/projects/kinds";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { useListDetail } from "@/foundation/ui/kit/layout/useListDetail";
import { useVisibleProjects } from "@/features/projects/ui";
import { storage } from "@/features/github/ui/storage";
import { DETAIL_MIN_WIDTH } from "@/features/github/ui/GitHubTab";
import { allGitHubSections, allGitHubSelectedText, parseAllGitHubSelected, type AllGitHubSelection } from "./allGitHubModel";

/** 全 GitHub の画面の状態と操作（AllGitHubPage が描く） */
export function useAllGitHubPage() {
  const [kind, setKind] = useSetting(storage.settings.allKind);
  // 開いているものは種類ごとに覚える（切り替えたら、その種類で開いていたものに戻る）
  const [selectedText, setSelectedText] = useSetting(storage.settings.allSelected(kind));
  // サイドバーと同じ並び（アーカイブしたものは入らない。タグの絞り込みはチャットの一覧のものなので当てない）。共通は GitHub に連携しないので外す
  const { active } = useVisibleProjects();
  const projects = active.filter(isUserProject);
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const sections = allGitHubSections(kind, projects);
  // しまった・消したプロジェクトのものは開かない
  const parsed = parseAllGitHubSelected(kind, selectedText);
  const selected = parsed && names.has(parsed.projectId) ? parsed : null;
  const layout = useListDetail({ width: storage.settings.allListWidth, hidden: storage.settings.allListHidden, min: 280, keep: 480, detailMin: DETAIL_MIN_WIDTH, hasSelection: !!selected });
  const select = (s: AllGitHubSelection | null) => setSelectedText(s ? allGitHubSelectedText(s) : "");
  return { kind, setKind, projects, names, sections, selected, select, layout };
}

export type AllGitHubPageState = ReturnType<typeof useAllGitHubPage>;
