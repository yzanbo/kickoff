// groups の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const groupsSettings = { ungroupedAt: storage.settings.ungroupedAt } as const;

export { GroupPickFlyout } from "./GroupPickFlyout";
export { askNewGroupName, createGroup, deleteGroup, renameGroup, runWithAlert } from "./groupDialogs";
export { NO_GROUPS, useGroupsOf } from "./stores/groups";
export { groupSortKeys, moveGroup, orderGroupBuckets, splitAtUngrouped, UNGROUPED_SORT_ID, ungroupedPosition, type GroupMove, type SavedUngroupedSpot } from "./groupOrder";
export { saveGroupOrder } from "./saveGroupOrder";
export { groupsApi } from "./api/groups";
export { GroupChip } from "./GroupChip";
export { GroupNameInput } from "./GroupNameInput";
export { useGroupMenu } from "./GroupMenu";
export { GroupPickMenu } from "./GroupPickMenu";
export { GroupPicker } from "./GroupPicker";
export { groupNameIn, useGroup, useGroups } from "./stores/groups";
