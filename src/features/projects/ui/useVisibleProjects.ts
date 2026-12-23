import { useMemo } from "react";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { useProjectChatsLoaded, useProjectChatsValue } from "./projectChats";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { sidebarOrder } from "@shared/projects/order";
import { useProjectGroups } from "./groups/store";
import { archivedProjects, recentOrder } from "./projectOrder";
import { matchesGroupFilter } from "./groupFilterModel";
import { useProjectGroupFilter } from "./groups/useProjectGroupFilter";

/**
 * サイドバーと同じく見せるプロジェクト（サイドバー・全プロジェクトの画面・⌘⇧A・パネルのタブ・下のパネルで共通）:
 * active = しまっていない（アーカイブしていない）もの。サイドバーの並び（先頭に共通、グループの見出しの順に、中は固定したもの、そのあと見出しの「並び順」で手動の並び / 最近動いた順）。
 * visible = active のうち、見出しの「グループ」の絞り込みに合うもの（サイドバー・全プロジェクトのボードに出す並び）。共通はグループに入らず、いつも先頭に残す。
 * archived = しまったもの（名前順）のうち、グループの絞り込みに合うもの。
 * 最近動いた順のときだけチャットの一覧から並び（プロジェクトの ID の順）を読み、チャットが動いても並びが変わらなければ描き直さない。
 * loaded = 並びの元が届いたか（プロジェクトとグループの一覧と、最近動いた順ならアーカイブしていないチャット。届くまでの並びは途中のもので、
 * 最近動いた順は作った時刻の順。サイドバーは届くまで、選んでいるプロジェクトを自動で書き換えない）
 */
export function useVisibleProjects() {
  const { projects, loaded: projectsLoaded } = useProjects();
  const { layout, loaded: groupsLoaded } = useProjectGroups();
  const groupFilter = useProjectGroupFilter();
  const [order] = useSetting(storage.settings.listOrder);
  const recentIds = useProjectChatsValue(
    (chats) =>
      recentOrder(projects, layout, chats)
        .map((p) => p.id)
        .join(","),
    order === "recent",
  );
  const chatsLoaded = useProjectChatsLoaded(order === "recent");
  const { selected } = groupFilter;
  const lists = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    const active = recentIds === undefined ? sidebarOrder(projects, layout) : recentIds.split(",").flatMap((id) => byId.get(Number(id)) ?? []);
    const matches = (project: Project) => matchesGroupFilter(project, selected, layout);
    return {
      active,
      visible: active.filter((p) => isCommonProject(p) || matches(p)),
      archived: archivedProjects(projects).filter(matches),
    };
  }, [projects, layout, recentIds, selected]);
  return { ...lists, groupFilter, loaded: projectsLoaded && groupsLoaded && chatsLoaded };
}
