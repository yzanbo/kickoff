// chatList の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

export { askNewGroup, MoveToGroupItem, MoveToProjectItem } from "./menu/MoveItems";
export { ChatMenuItems } from "./menu/ChatMenuItems";
export { ChatMenu } from "./menu/ChatMenu";
export { OpenTaskItem } from "./menu/OpenTaskItem";
export { chatMenuActions, preloadChatMenuActions, type ChatMenuActionProps } from "./menu/chatMenuActions";
export { BucketColorItem } from "./BucketColorItem";
export type { DraftTabSpot } from "./manualOrder";
export { useChatSelectionState, type ChatSelection } from "./selection/chatSelection";
export { draggedIds, openChatMenu, withChildChats } from "./selection/selectionModel";
export { SelectionBar } from "./selection/SelectionBar";
export { ActiveChatsPalette } from "./activeChats/ActiveChatsPalette";
export type { ActiveChatsRequest } from "./activeChats/openActiveChats";
export { chatListOptions } from "./bucketOrderModel";
export { useChatListBuckets, useChatOrder, useManualChatReorder } from "./chatOrder";
export { familyCounts, familyIndex, withCountedDescendants } from "./familyCounts";
export { useChatFamilies } from "./useChatFamilies";
export { StateCornerCounts, cornerCountsSummary } from "./StateCornerCounts";
export { AllProjectsStateScopes } from "./activeChats/StateScopeGroup";
export { StateChip } from "./StateChip";
export { ArchivableItems, ColumnBody, type ArchivedItems } from "./ArchivableItems";
export { chatItemProps, itemProps } from "./chatItemProps";
export { bucketChats, bucketMembers, flattenBucketChats, newChatPlaceOf, type BucketBy, type BucketContext, type BucketHead, type BucketKind, type ChatBucket } from "./buckets";
export { opensByDefault } from "./bucketFoldModel";
export { chatTaskSources, dropChatsOnTask, taskDropTargetOf, type ChatTaskSource, type TaskDropTarget } from "./chatTasks";
export { useTaskTargets } from "./taskDrop";
export { pinnedKey, projectKey } from "./bucketHeads";
export { useChatBuckets } from "./useChatBuckets";
export { CHAT_ORDERS, GROUPING_META, ORDER_META, useChatLayout } from "./chatLayout";
export { headShownField, SIDEBAR_GROUPINGS, type HeadShownField, type SidebarGrouping } from "./chatGrouping";
export { confirmRemoveView, NamedViewTabs } from "./NamedViewTabs";
export { CHAT_DRAG, GROUP_DRAG_TYPE, startChatDrag, startDraftDrag, useChatDragging, type DraftRef } from "./drag";
export { useGroupTargets } from "./groupDrop";
export { useGroupActions } from "./useGroupActions";
export { archiveDroppedChats, chatDropLookup, dropChatsToGroup, restoreDroppedChats, type GroupDropTarget } from "./dropActions";
export { groupPlanSize, planGroupDrop, planTaskDrop, skipBusy, type DropLookup, type GroupDropHandles, type GroupDropPlan, type TaskDropPlan } from "./dropPlan";
export { markAt, PASS, type ReceiverLookup, type TargetRule, type TargetRules, type TargetVerdict } from "./dropTargetModel";
export { DropReceiverScope, targetMarkClass, useDropReceiver, useTargetMark, useTargetMarks, useTargetProps, type TargetRun } from "./useDropReceiver";
export { archiveRule, groupRule, projectMoveRule, restoreRule, taskRule, type ArchiveTargetContext, type GroupTargetContext, type GroupTargetPlan, type ProjectTargetContext } from "./dropRuleModel";
export type { ArchivePlan } from "./dropPlan";
export { canMoveTogether, mixesPinned } from "./manualOrder";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const chatListSettings = {
  sections: storage.settings.sections,
  order: storage.settings.order,
} as const;
export { StateChatsPopover, bucketTone, chatsByState } from "./StateChatsPopover";
export { BucketChip } from "./StateChip";
export { chatHead, draftHead, draftTaskPhase, groupHeads, workplaceHead } from "./bucketHeads";
export { sortBuckets, type DraftTarget } from "./buckets";
export { CHAT_GROUPING_LABELS, type ChatGrouping } from "./chatGrouping";
export { draftAnchor } from "./manualOrder";
export { useBucketContext, useBucketHueOf } from "./useChatBuckets";
export { isHuedGrouping } from "./bucketHues";
