import { useMemo } from "react";
import { isCommonProject } from "@shared/projects/kinds";
import { matchesTags } from "@shared/projects/tags";
import type { Project } from "@shared/projects/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { useProjectChatsLoaded, useProjectChatsValue } from "./projectChats";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { sidebarOrder } from "@shared/projects/order";
import { useProjectGroups } from "./groups/store";
import { archivedProjects, recentOrder } from "./projectOrder";
import { useProjectTagFilter } from "./projectTagFilter";

/**
 * サイドバーと同じく見せるプロジェクト（サイドバー・全プロジェクトの画面・⌘⇧A・パネルのタブ・下のパネルで共通）:
 * active = しまっていない（アーカイブしていない）もの。サイドバーの並び（先頭に共通、グループの見出しの順に、中は固定したもの、そのあと見出しの「並び順」で手動の並び / 最近動いた順）。
 * visible = active のうち、見出しの「タグ」の絞り込みに合うもの（サイドバー・全プロジェクトのボードに出す並び）。共通はタグを持たず、いつも先頭に残す。
 * archived = しまったもの（名前順）のうち、タグの絞り込みに合うもの。
 * 最近動いた順のときだけチャットの一覧から並び（プロジェクトの ID の順）を読み、チャットが動いても並びが変わらなければ描き直さない。
 * loaded = 並びの元が届いたか（プロジェクトとグループの一覧と、最近動いた順ならアーカイブしていないチャット。届くまでの並びは途中のもので、
 * 最近動いた順は作った時刻の順。サイドバーは届くまで、選んでいるプロジェクトを自動で書き換えない）
 */
export function useVisibleProjects() {
  const { projects, loaded: projectsLoaded } = useProjects();
  const { layout, loaded: groupsLoaded } = useProjectGroups();
  const tagFilter = useProjectTagFilter();
  const [order] = useSetting(storage.settings.listOrder);
  const recentIds = useProjectChatsValue(
    (chats) =>
      recentOrder(projects, layout, chats)
        .map((p) => p.id)
        .join(","),
    order === "recent",
  );
  const chatsLoaded = useProjectChatsLoaded(order === "recent");
  const { selected, active: tagged } = tagFilter;
  // 絞り込みは tagFilter.matches と同じ決まり（matches は描くたびに作られるので、selected から引く）
  const lists = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    const active = recentIds === undefined ? sidebarOrder(projects, layout) : recentIds.split(",").flatMap((id) => byId.get(Number(id)) ?? []);
    const matches = (project: Pick<Project, "tags">) => matchesTags(project.tags, selected);
    return {
      active,
      visible: tagged ? active.filter((p) => isCommonProject(p) || matches(p)) : active,
      archived: archivedProjects(projects).filter(matches),
    };
  }, [projects, layout, recentIds, selected, tagged]);
  return { ...lists, tagFilter, loaded: projectsLoaded && groupsLoaded && chatsLoaded };
}
