// chatList の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

export { askNewGroup, MoveToGroupItem, MoveToProjectItem } from "./menu/MoveItems";
export { ChatMenuItems } from "./menu/ChatMenuItems";
export { ChatMenu } from "./menu/ChatMenu";
export { chatMenuActions, type ChatMenuActionProps } from "./menu/chatMenuActions";
export { BucketColorItem } from "./BucketColorItem";
export type { DraftTabSpot } from "./manualOrder";
export { ChatSelectionContext, keepRowFocus, rowChatOrder, useChatSelection, useChatSelectionState, visibleRows, type ChatSelection } from "./selection/chatSelection";
export { draggedIds, topmostChats, withChildChats } from "./selection/selectionModel";
export { SelectionBar } from "./selection/SelectionBar";
export { ActiveChatsPalette } from "./activeChats/ActiveChatsPalette";
export type { ActiveChatsRequest } from "./activeChats/openActiveChats";
export { chatListOptions, useChatOrder, useManualChatReorder } from "./chatOrder";
export { StateCornerCounts, cornerCountsSummary } from "./StateCornerCounts";
export { AllProjectsStateScopes } from "./activeChats/StateScopeGroup";
export { StateChip } from "./StateChip";
export { BucketTree, type HeadSpec, type HeadTable } from "./BucketTree";
export { ChatRowFace, ChatRowTime } from "./ChatRowFace";
export { activeOf, ArchivableItems, archivedOf, ColumnBody } from "./ArchivableItems";
export { chatItemProps } from "./chatItemProps";
export { bucketMembers, newChatPlaceOf, type BucketBy, type BucketHead, type ChatBucket } from "./buckets";
export { opensByDefault } from "./bucketTreeModel";
export { chatTaskSources, dropChatsOnTask, taskDropTargetOf, type ChatTaskSource, type TaskDropTarget } from "./chatTasks";
export { useTaskDropTargets } from "./taskDrop";
export { pinnedKey, projectKey } from "./bucketHeads";
export { useChatBuckets } from "./useChatBuckets";
export { CHAT_ORDERS, GROUPING_META, ORDER_META, useChatLayout } from "./chatLayout";
export { CHAT_GROUPINGS, headShownField, type HeadShownField } from "./chatGrouping";
export { confirmRemoveView, NamedViewTabs } from "./NamedViewTabs";
export { CHAT_DRAG, draggedChats, draggingChats, GROUP_DRAG_TYPE, PROJECT_DRAG_TYPE, startChatDrag, startDraftDrag, useChatDragging, useChatDropTarget, useChatDropTargets, type DraftRef } from "./drag";
export { useGroupDrop } from "./groupDrop";
export { archiveDroppedChats, chatDropLookup, dropChatsToGroup, restoreDroppedChats } from "./dropActions";
export { planArchiveDrop, planProjectMove, planRestoreDrop, planTaskDrop, skipBusy, type TaskDropPlan } from "./dropPlan";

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
