// notes の画面の API（ほかの機能から読むもの）
export { SideNote } from "./SideNote";
export { useNoteList } from "./store";
export { MissingFolderNotice } from "./MissingFolderNotice";
export { askToRecreateFolder } from "./recreateFolder";
export { notesApi } from "./api";
export { confirmLeaveNote, confirmLeaveNotesUnder, noteDocKey } from "./noteLeave";
export { trashNote } from "./noteTrash";
export { noteRelocators } from "./noteRelocators";
export { noteTaskSources, type NoteTaskBadge, type NoteTaskLookup, type NoteTaskSource } from "./noteTasks";
export { NOTE_DRAG } from "./tree/noteDrag";
export { afterRowRename, type RowRename } from "./tree/rowRename";
export { openInDocsWindow } from "./docsWindow";
export { movedNoteTab, noteTabOf } from "./notePanel";
export { showNoteChat } from "./chat/showNoteChat";
export { currentNoteAreas } from "./commonNotes";
export { noteAddons, type NoteAddon, type NoteAddonState, type NoteBannerProps, type NotePatch, type NoteRowMark, type NoteSectionToolProps, type OpenNoteRef } from "./noteAddons";
