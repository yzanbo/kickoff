// chatList の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

export { askNewGroup, MoveToGroupItem, MoveToProjectItem } from "./menu/MoveItems";
export { ChatMenuItems } from "./menu/ChatMenuItems";
export { ChatMenu } from "./menu/ChatMenu";
export { chatMenuActions, preloadChatMenuActions, type ChatMenuActionProps } from "./menu/chatMenuActions";
export { BucketColorItem } from "./BucketColorItem";
export type { DraftTabSpot } from "./manualOrder";
export { useChatSelectionState, type ChatSelection } from "./selection/chatSelection";
export { draggedIds, topmostChats, withChildChats } from "./selection/selectionModel";
export { SelectionBar } from "./selection/SelectionBar";
export { ActiveChatsPalette } from "./activeChats/ActiveChatsPalette";
export type { ActiveChatsRequest } from "./activeChats/openActiveChats";
export { chatListOptions } from "./bucketOrderModel";
export { useChatListBuckets, useChatOrder, useManualChatReorder } from "./chatOrder";
export { StateCornerCounts, cornerCountsSummary } from "./StateCornerCounts";
export { AllProjectsStateScopes } from "./activeChats/StateScopeGroup";
export { StateChip } from "./StateChip";
export { activeOf, ArchivableItems, archivedOf, ColumnBody } from "./ArchivableItems";
export { chatItemProps } from "./chatItemProps";
export { bucketMembers, newChatPlaceOf, type BucketBy, type BucketHead, type BucketKind, type ChatBucket } from "./buckets";
export { opensByDefault } from "./bucketFoldModel";
export { chatTaskSources, dropChatsOnTask, taskDropTargetOf, type ChatTaskSource, type TaskDropTarget } from "./chatTasks";
export { useTaskDropTargets, useTaskTargets } from "./taskDrop";
export { pinnedKey, projectKey } from "./bucketHeads";
export { useChatBuckets } from "./useChatBuckets";
export { CHAT_ORDERS, GROUPING_META, ORDER_META, useChatLayout } from "./chatLayout";
export { CHAT_GROUPINGS, headShownField, type HeadShownField } from "./chatGrouping";
export { confirmRemoveView, NamedViewTabs } from "./NamedViewTabs";
export { CHAT_DRAG, GROUP_DRAG_TYPE, PROJECT_DRAG_TYPE, startChatDrag, startDraftDrag, useChatDragging, type DraftRef } from "./drag";
export { useGroupDrop, useGroupTargets } from "./groupDrop";
export { archiveDroppedChats, chatDropLookup, dropChatsToGroup, restoreDroppedChats } from "./dropActions";
export { planTaskDrop, skipBusy, type TaskDropPlan } from "./dropPlan";
export { markAt, PASS, type ReceiverLookup, type TargetRule, type TargetRules, type TargetVerdict } from "./dropTargetModel";
export { DropReceiverScope, targetMarkClass, useDropReceiver, useTargetMark, useTargetMarks, useTargetProps, type TargetRun } from "./useDropReceiver";
export { archiveRule, groupRule, projectMoveRule, restoreRule, taskRule, type ArchiveTargetContext, type GroupTargetContext, type GroupTargetPlan, type ProjectTargetContext } from "./dropRuleModel";
export type { ArchivePlan } from "./dropPlan";
export { canMoveTogether } from "./manualOrder";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const chatListSettings = {
  projectCompact: storage.settings.projectCompact,
  sections: storage.settings.sections,
  order: storage.settings.order,
  compact: storage.settings.compact,
  showArchived: storage.settings.showArchived,
  bucketColors: storage.settings.bucketColors,
} as const;
export { StateChatsPopover, bucketTone, chatsByState } from "./StateChatsPopover";
export { BucketChip } from "./StateChip";
export { chatHead, draftHead, groupHeads, workplaceHead } from "./bucketHeads";
export { sortBuckets, type DraftTarget } from "./buckets";
export { CHAT_GROUPING_LABELS, type ChatGrouping } from "./chatGrouping";
export { draftAnchor } from "./manualOrder";
export { useBucketContext, useBucketHueOf } from "./useChatBuckets";
export { isHuedGrouping } from "./bucketHues";
