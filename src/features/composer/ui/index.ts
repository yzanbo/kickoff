// 入力欄の入口（ほかの機能はここだけを読む。まだ中のファイルを直接読む所は、読み手を直す単位でここへ寄せる）
import { storage } from "./storage";
export { voiceReplies, type VoiceReply } from "./selectors";
export { SendCancelled } from "./useComposerSend";
export { useChatSend } from "./send/chatSend";
export { appendToDraft, caretInserter, startComposerDrafts } from "./appendToDraft";
export { appendDraft, chatComposerDraft, clearDraft, draftGone, draftMoved, keyedDraft, settingDraft, useDraftText, type ComposerDraft } from "./composerDraft";
export { focusComposer, focusComposerWhenShown, focusDraft, useComposerInsert } from "./composerFields";
export { claimVoiceHandoff, composerPills, composerSlots, loadComposerSlots, type ComposerMeterProps, type ComposerTopRowProps, type ComposerPillProps, type ComposerVoiceHooks, type ComposerVoiceModeInput, type FieldBridge, type FieldVoice, type FieldVoiceMode } from "./composerSlots";
export { MessageField, useMessageField, type MessageFieldState } from "./MessageField";
export { useSendKeyHints } from "./useSendKeyHints";
export { composerKeys } from "./keys";
export { draftFiles, hasUploading, holdsFile } from "./draftFiles";
export { useDraftFiles } from "./useDraftFiles";
export { useEditHold } from "./useEditHold";
export { refreshSlashCommands } from "./suggest/useSuggest";
export { AttachButton } from "./AttachButton";
export { PendingFileChips } from "./PendingFileChips";
export { Composer } from "./Composer";
export type { ComposerSend, OutgoingMessage } from "./composerModel";
export { createNewChatDraft, cutUploads, cutWaiting, discardNewChatDraft, draftBodyOf, draftTitleOf, isBlankDraft, newChatComposerDraft, newChatDraft, patchNewChatDraft, readNewChatDrafts, subscribeNewChatDrafts, useNewChatDraft, useNewChatDrafts, type DraftTask, type NewChatDraft, type NewChatDraftTarget } from "./newChatDrafts";
export { watchDraftLinks } from "./draftLinks";

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const composerSettings = { compact: storage.settings.compact } as const;
export { noteWaitTexts, useQueueMode, type SendKeyLabels } from "./QueueModeToggle";
export type { SendWhen } from "./composerKeys";
