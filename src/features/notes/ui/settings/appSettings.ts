// notes がアプリの設定に出す節と欄: ノート・「表示」のチャットからノートを開く場所・「ゴミ箱と整理」の共通のノートのゴミ箱
import { StickyNote } from "lucide-react";
import type { SettingsItemDef, SettingsSectionDef } from "@/features/settings/ui";
import { NoteSettings } from "./NoteSettings";
import { NoteOpenField } from "./DisplayFields";
import { CommonNotesTrash } from "./CommonNotesTrash";
import { COMMON_NOTES_TRASH_ITEM_NAME, NOTE_OPEN_ITEM_NAME, NOTES_SECTION_NAME } from "@shared/notes/settingsNames";

export const notesSection: SettingsSectionDef = { ...NOTES_SECTION_NAME, icon: StickyNote, order: 90, Component: NoteSettings };
export const noteOpenItem: SettingsItemDef = { ...NOTE_OPEN_ITEM_NAME, order: 160, Component: NoteOpenField };
export const commonNotesTrashItem: SettingsItemDef = { ...COMMON_NOTES_TRASH_ITEM_NAME, order: 35, Component: CommonNotesTrash };
