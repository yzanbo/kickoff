// 下書きの作成先のグループの片付け（消したグループの ID のまま送ると、コアに断られるため）
import { onServerEvent } from "@/foundation/ui/api/events";
import { watchDraftLinks } from "@/features/composer/ui";
import { groupsApi } from "@/features/groups/ui";

/** グループを消したら、そのグループを作成先にした下書きを、グループなしに戻す（やめるときは返り値を呼ぶ。決まりは watchDraftLinks） */
export const watchDraftGroups = (): (() => void) =>
  watchDraftLinks({
    idOf: (draft) => draft.group,
    cleared: { group: undefined, groupName: undefined },
    load: async (projectId) => (await groupsApi.groups(projectId)).map((g) => g.id),
    onDeleted: (leave) => onServerEvent("group_deleted", (e) => leave(e.project_id, e.id)),
  });
