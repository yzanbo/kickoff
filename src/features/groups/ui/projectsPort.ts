// projects の登録先 projectChatGroups の実装（プロジェクトの画面は、グループの一覧が届くまで前のプロジェクトの画面を出す）
import type { ProjectChatGroups } from "@/features/projects/ui";
import { useKeyedStore } from "@/foundation/ui/store/useStore";
import { groupsStore } from "./stores/groups";

function useLoad(projectId: number) {
  const { loaded, error } = useKeyedStore(groupsStore, projectId);
  return { loaded, error };
}

export const groupsForProjects: ProjectChatGroups = { useLoad };
