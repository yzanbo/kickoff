// notes がプロジェクトの画面の表（projectViews）に出す画面: ノート（プロジェクトの外のフォルダ。作業場所には関係しない）
import { StickyNote } from "lucide-react";
import { NOTES_VIEW_NAME } from "@shared/notes/viewNames";
import type { ProjectViewDef } from "@/features/projects/ui";
import type { ChatSideAdd } from "@/features/chatPanel/ui";
import { NotesViewPage, RecentNotesSubmenu } from "./projectViewPages";

export const notesView: ProjectViewDef = { id: "notes", ...NOTES_VIEW_NAME, icon: StickyNote, group: "notes", order: 70, common: true, places: ["toolPanel", "chatSide"], Page: NotesViewPage };

/** チャットの右の欄の「＋ ▾」のノート: ノートの画面の代わりに最近変えたノートの一覧（1 つのノートをチャットの横に開く。ツールパネルにない開き方） */
export const notesChatSideAdd: ChatSideAdd = { view: "notes", Submenu: RecentNotesSubmenu };
