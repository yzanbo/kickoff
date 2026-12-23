// プロジェクトのグループの一覧と No Project Group の位置。アプリを開いたときに 1 回読み、変わったらサーバーの知らせで丸ごと入れ替える
import { EMPTY_GROUP_LAYOUT, type ProjectGroupLayout } from "@shared/projects/groups";
import type { ReduceTable } from "@/foundation/ui/store";
import { createStore } from "@/foundation/ui/store/createStore";
import { useStore } from "@/foundation/ui/store/useStore";
import { projectGroupsApi } from "@/features/projects/ui/api/projectGroups";

const reduceLayout: ReduceTable<ProjectGroupLayout> = { project_groups: (_layout, event) => event.layout };

const groupsStore = createStore<ProjectGroupLayout>({ load: () => projectGroupsApi("GET /api/project-groups"), reduce: reduceLayout });

/** いまの一覧（部品の外から読む。まだ届いていなければ空） */
export const currentGroupLayout = (): ProjectGroupLayout => groupsStore.get().data ?? EMPTY_GROUP_LAYOUT;

/** グループの一覧と位置（届く前は空。並びの決まる所は loaded も見る） */
export function useProjectGroups(): { layout: ProjectGroupLayout; loaded: boolean; error?: string } {
  const { data, error } = useStore(groupsStore);
  return { layout: data ?? EMPTY_GROUP_LAYOUT, loaded: data !== undefined, error };
}
