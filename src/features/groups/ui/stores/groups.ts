// プロジェクトごとのグループの一覧（サイドバー・プロジェクトの画面・タブの列・チャットの見出し・新しいチャットで共通）。
// 使い始めたときにプロジェクトごとに 1 回読み、作る・名前を変える・並べ替える・消すはサーバーの知らせで直す。並びはサイドバーと同じ（position → id）
import { useMemo } from "react";
import type { ChatGroup } from "@shared/groups/types";
import type { ReduceTable } from "@/foundation/ui/store";
import { groupsApi } from "@/features/groups/ui/api/groups";
import { settleUngroupedSpot } from "@/features/groups/ui/settleUngroupedSpot";
import { createKeyedStore } from "@/foundation/ui/store/keyedStore";
import { useKeyedStore, useKeyedStores } from "@/foundation/ui/store/useStore";

/** グループのないプロジェクト・読み込み中の空の一覧（描くたびに作らない。書き換えない） */
export const NO_GROUPS: ChatGroup[] = Object.freeze([]) as unknown as ChatGroup[];

const byPosition = (a: ChatGroup, b: ChatGroup) => a.position - b.position || a.id - b.id;

/** 知らせでそのプロジェクトのグループの一覧を直す（作った・変えたものは並び順の位置へ。関係なければ同じ一覧） */
export const reduceGroups: ReduceTable<ChatGroup[], number> = {
  group: (list, event, projectId) => (event.group.project_id === projectId ? [...list.filter((g) => g.id !== event.group.id), event.group].sort(byPosition) : list),
  group_deleted: (list, event, projectId) => (event.project_id === projectId && list.some((g) => g.id === event.id) ? list.filter((g) => g.id !== event.id) : list),
};

export const groupsStore = createKeyedStore<number, ChatGroup[]>({
  load: async (projectId) => {
    const groups = await groupsApi.groups(projectId);
    const ids = groups.map((g) => g.id);
    settleUngroupedSpot(projectId, ids);
    return groups;
  },
  reduce: reduceGroups,
  dropOn: { project_deleted: (e) => e.id },
});

/** そのプロジェクトのグループ（読み込み中・グループのないプロジェクトは空） */
export const useGroups = (projectId: number | undefined): ChatGroup[] => useKeyedStore(groupsStore, projectId).data ?? NO_GROUPS;

/** いくつかのプロジェクトのグループを引く関数（読み込み中は空。どれかが変わると新しい関数になる） */
export function useGroupsOf(projectIds: readonly number[]): (projectId: number) => ChatGroup[] {
  const get = useKeyedStores(groupsStore, projectIds);
  return useMemo(() => (projectId: number) => get(projectId).data ?? NO_GROUPS, [get]);
}

/** グループ名（グループなし・読み込み中・もうないグループは undefined） */
export const groupNameIn = (groups: readonly ChatGroup[], groupId: number | null | undefined): string | undefined =>
  groupId == null ? undefined : groups.find((g) => g.id === groupId)?.name;

/** 1 つのチャットのグループ（名前と色。グループなし・読み込み中・もうないグループは undefined） */
export const useGroup = (projectId: number, groupId: number | null | undefined): ChatGroup | undefined => {
  const groups = useGroups(projectId);
  return groupId == null ? undefined : groups.find((g) => g.id === groupId);
};
