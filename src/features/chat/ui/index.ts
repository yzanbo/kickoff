// チャットの画面の入口（ほかの機能はここだけを読む。まだ中のファイルを直接読む所は、読み手を直す単位でここへ寄せる）
import { storage } from "./storage";
export { ChatStateMark } from "./state/ChatStateMark";
export { activityOf, activityText, latestOf } from "./state/stall";
export { relativeOf } from "./timeline/relativePath";
export { memoLast, type ChatSource } from "./store/chatSelector";
export { chatLog, defineChatSelector, prefetchChats, useChatDetail, useChatOf, useOpenChat, useStreaming } from "./store/useChatStore";
export { chatRuntime, chatTail, chatWindow } from "./store/selectors";
export { PastWorkplacesProvider, usePastWorkplaceAt } from "./screen/pastWorkplace";
export { setSendExtras } from "./send/sendExtras";
export { chatQueueApi } from "./api/queue";
export { chatsApi } from "./api/chats";
export { turnsApi } from "./api/turns";
export { approvalsApi } from "./api/approvals";
export { readApprovals, subscribeApprovals, useApprovals, useApprovalsLoaded } from "./store/approvals";
export { chatRoleOf, type ChatHost, type ChatRole, type NewChatPlace, type NewChatSeed, type SidePanelHandle, type SidePanelPort } from "./screen/chatHost";
export { NewChatItem, NewChatPlaceBadges, startChatAt, useNewChatPlace } from "./open/NewChatItem";
export { askInNewChatOf, ChatScreenContext, useChatScreen, useOptionalChatScreen, type ChatScreenValue } from "./screen/chatScreen";
export { activeChatScreen, isScreenShown, lastPressedElement, lastPressedScreen, screenAt, screenOfChat, shownChatIds, useRegisterScreen, type ScreenPorts } from "./screen/chatScreens";
export { clearKeepAlive, KeepAliveContext, setKeepAlive, useKeepAlive, useKeepAliveHold, useKeepAliveWhile } from "./screen/keepAlive";
export { Elapsed } from "./parts/Elapsed";
export {
  ActivityNavContext,
  SubagentNavContext,
  TimelineNavContext,
  useActivityNav,
  useOptionalActivityNav,
  useOptionalSubagentNav,
  useOptionalTimelineNav,
  usePortValue,
  useSubagentNav,
  useTimelineNav,
  type ActivityFilter,
  type ActivityFocus,
  type ActivityNav,
  type ChatShowing,
  type SubagentNav,
  type TimelineNav,
} from "./screen/ports";
export { openAll, openKey, setOpen, timelineView, useTimelineOpen } from "./timeline/timelineView";
export { TimelineBusyContext, useTimelineBusy } from "./timeline/timelineBusy";
export type { RenderScope, ToolCall } from "./timeline/toolCall";
export { addTargetsOf } from "./screen/addTargets";
export { chatFileLinks, chatFileLinksPort, ChatFileLinksContext, chatFileTitle, fileLinkTitle, openByClick, useChatFileLinks, useChatFileSource, type ChatFileLinks, type ChatFileLinksPort, type ChatFilePlace, type ChatFileSource, type FileOpenPlace } from "./screen/fileLinks";
export { CHAT_SIDE_SURFACE, CHATS_SURFACE, chatSidePanel, chatsPanel, openChatTab, useShownInChatSide } from "./places";
export { chatRecent } from "./open/chatRecent";
export { aiOpenRecents } from "./open/aiOpenRecents";
export { aiToolViewItems, defineAiToolViewItem } from "./open/aiToolViewItems";
export { chatOpenPlace, childCardAttach, createdChildPlace, openAskChild, openChat, openChatById, type AskChildTarget, openCreatedChild, openInRootSide, resolveOpenPlace } from "./open/openChat";
export { addChat, addChats, knownChat, knownParentOf } from "./store/knownChats";
export { appendBlock, quoteCode, quoteComment } from "./quote";
export { chatDrafts, forgetChatDrafts, useDraftedChatIds, type ChatDraftOwner } from "./chatDrafts";
export { chatTargetName, chatTitle, NEW_CHAT_TITLE } from "./chatTitle";
export { closeChatWithChoice } from "./closeChat";
export { chatPaneSlot } from "./screen/ports";
export { ancestorsOf, descendantStates, rootChatOf, settledOf, topmostChats } from "./state/descendants";
export { canMarkSeen, confirmArchiveChats, confirmChatsToGroup, confirmDeleteChats, confirmMoveChatToProject, eachChat, markChatsSeen, moveDroppedChatToProject, passedBefore, togglePinChat, type BeforeChange } from "./chatActions";
export { aiToolViews, toolText } from "./tools/toolText";
export { SNAP_PX, scrollsUpKey, snapTarget } from "./parts/followScroll";
export { useFollowScroll } from "./parts/useFollowScroll";
export { LinkedItemChip } from "./parts/LinkedItemChip";
export { AgentListChip, type AgentListRow } from "./parts/AgentListChip";
export { CreatedChatMarks } from "./parts/ChatLinkChip";
export { useActionButton } from "./parts/useActionButton";
export { Working } from "./parts/Working";
export { DefaultOpenPlace, OpenPlaceButtons, placesOf, usePlaceCaps, type OpenPlace } from "./parts/OpenPlaceControls";
export { ChipWord, ComposerChip } from "./parts/ChatPill";
export { ChatStateCounts } from "./state/ChatStateCounts";
export { StatusSlot } from "./state/StatusSlot";
export { summaryState } from "./state/chatState";
export { useChatStates } from "./state/chatStates";
export { waitingChats } from "./state/chatState";
export { noteChatsOf, pinnedCountOf, untilChatsLoaded, usePinnedCount } from "./store/chatFamilies";
export { currentChats, NO_CHATS, useChats, useChatsWithChildren, useChatsWithChildrenByProject, useChildChats, useNoteChatOf } from "./store/knownChats";
export { noteQueueOf, useNoteQueue, type NoteQueue } from "./store/noteQueue";
export { useKnownChat, useKnownChats } from "./store/knownChatHooks";
export type { ChipsPortal } from "./screen/chipsPortal";
export { useChatsLinkedTo } from "./store/linkedChats";
export { useProjectChatsWithNoteChats } from "./store/projectChats";
export { checkBusyWorkplace } from "./workplace/busyWorkplace";
export { LineageTrail } from "./parts/LineageTrail";
export { ChatReadToggleItem, ReadToggleItem } from "./parts/ReadToggleItem";
export { BulkSeenItem, ProjectBulkSeenItem, markTargetsSeen, useListedSeenPlan } from "./parts/BulkSeenItem";
export { bulkSeenLabel, bulkSeenNote, type BulkSeenPlan } from "./state/bulkSeenModel";
export { readHolds } from "./state/readHolds";
export { reportReadFailure, setChatRead, toggleChatsRead } from "./state/readToggle";
export { chatKeys } from "./keys";
export { chatCommandOf, chatCommands, chatRenameRequests, runChatCommand, shownChatOf, shownChatSources, type ShownChatSource } from "./chatCommands";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const chatSettings = {
  childOpenOnCreate: storage.settings.childOpenOnCreate,
  subagentOpenIn: storage.settings.subagentOpenIn,
  childOpenIn: storage.settings.childOpenIn,
  fileOpenIn: storage.settings.fileOpenIn,
};
export { busyBlockReason } from "./state/chatBusy";
export { chatTitleEditor, useChatRename } from "./useChatRename";
export { workingFor } from "./currentWork";
export { useChatActivity } from "./currentWorkStore";
export { ChatTitleInput } from "./ChatTitleInput";
export { ChatLabel, ChatTaskChips, DraftLabel, TaskNumberChip } from "./parts/ChatLabel";
export { ChatProgress, rowProgressOf } from "./parts/ChatProgress";
export { TaskPhaseTone, TaskStateBadge, TaskStateChip } from "./parts/ChatTaskState";
export { TaskWaitMark } from "./parts/TaskWaitMark";
export { useWaitsShort } from "./parts/useWaitsShort";
export { useChatSearch } from "./chatSearch";
export { useChipsPortal } from "./screen/chipsPortal";
export { MainChatContext, useMainChat, useViewingChat, ViewingChatContext } from "./screen/mainChat";
export { PastWorkplace } from "./screen/pastWorkplace";
export { stalledAgents, type Activity } from "./state/stall";
export { byActive, useChatsByProject, useChatsLoaded, useChatsSettled, useChatsValue } from "./store/knownChats";
export type { ChatTitleEditor } from "./useChatRename";
export { currentChatSelection, useChatSelection, type ChatDisplaySelection } from "./selection/chatSelection";
export { BusyNeighborsNotice } from "./workplace/BusyNeighborsNotice";
export { useBusyNeighbors } from "./workplace/useBusyNeighbors";
export { busyNamesAt, useBusyPlaces, type BusyPlaces } from "./workplace/useBusyPlaces";
export { ChatRestrictionsControl, useChatRestrictionsControl } from "./restrictions/ChatRestrictionsControl";
export { RestrictionNotice } from "./restrictions/RestrictionNotice";
export { useDraftRestrictions, useDraftRestrictionsPopover, type DraftRestrictionsState } from "./restrictions/useDraftRestrictions";
