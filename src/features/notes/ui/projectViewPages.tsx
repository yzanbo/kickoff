// notes がプロジェクトの画面の表（projectViews）に出す画面の中身
import { viewWindowScope, type ProjectViewContext } from "@/features/projects/ui";
import type { ChatSideAddProps } from "@/features/chatPanel/ui";
import { openTab } from "@/features/panel/ui";
import { NoteTab } from "@/features/notes/ui/tree/NoteTab";
import { RecentNoteItems } from "@/features/notes/ui/links/NoteMenuItems";
import { noteTabOf, sideNoteScope } from "./notePanel";
import { readNoteArea } from "@shared/notes/areas";

/** 右サイドバーの右のタブの欄は右サイドバーだけの範囲（画面だけの別ウィンドウは、さらに別）。頼まれたノートは右サイドバーが渡す */
export const NotesViewPage = ({ place, project, openNote, takeRequest, windowed }: ProjectViewContext) => (
  <NoteTab
    key={project.id}
    projectId={project.id}
    scope={place !== "rightSidebar" ? undefined : windowed ? viewWindowScope(project.id, "notes") : sideNoteScope(project.id)}
    openNote={openNote && { ...openNote, area: readNoteArea(openNote.area) }}
    onOpenedNote={takeRequest}
  />
);

/** チャットの右の欄の「＋ ▾」のノート: 最近変えたノートを横に並べ、選ぶとその右の欄のノートのタブで開く */
export const RecentNotesSubmenu = ({ chat, panelKey }: ChatSideAddProps) => (
  <RecentNoteItems projectId={chat.project_id} onPick={(path) => openTab(panelKey, noteTabOf({ chatId: chat.id, projectId: chat.project_id, area: "notes", path }))} />
);
