// notes がプロジェクトの画面の表（projectViews）に出す画面の中身
import { viewWindowScope, type ProjectViewContext } from "@/features/projects/ui";
import type { ChatSideAddProps } from "@/features/chatPanel/ui";
import { openTab } from "@/features/panel/ui";
import { NoteTab } from "@/features/notes/ui/tree/NoteTab";
import { RecentNoteItems } from "@/features/notes/ui/links/NoteMenuItems";
import { noteTabOf, sideNoteScope } from "./notePanel";
import { readNoteArea } from "@shared/notes/areas";

/** ツールパネルの右のタブの欄はツールパネルだけの範囲（画面だけの別ウィンドウは、さらに別）。頼まれたノート・新しいノートはツールパネルが渡す */
export function NotesViewPage({ place, project, request, takeRequest, windowed }: ProjectViewContext) {
  const note = request?.kind === "note" ? request : undefined;
  return (
    <NoteTab
      key={project.id}
      projectId={project.id}
      scope={place !== "toolPanel" ? undefined : windowed ? viewWindowScope(project.id, "notes") : sideNoteScope(project.id)}
      openNote={note && { ...note, area: readNoteArea(note.area) }}
      newNote={request?.kind === "newNote"}
      takeRequest={takeRequest}
    />
  );
}

/** チャットの右の欄の「＋ ▾」のノート: 最近変えたノートを横に並べ、選ぶとその右の欄のノートのタブで開く */
export const RecentNotesSubmenu = ({ chat, panelKey }: ChatSideAddProps) => (
  <RecentNoteItems projectId={chat.project_id} onPick={(path) => openTab(panelKey, noteTabOf({ chatId: chat.id, projectId: chat.project_id, area: "notes", path }))} />
);
