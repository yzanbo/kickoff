// ノートのタブの種類（チャットの画面の右の欄とノートのタブの右に開くノート。自動で保存）。ui/contributes.ts が panelTabs に入れる
import { StickyNote } from "lucide-react";
import { pathTitle } from "@/foundation/ui/pathNames";
import { defineTabKind } from "@/features/panel/ui";
import { currentProjectsIndex } from "@/features/projects/ui";
import { confirmLeaveNote, noteDocKey } from "./noteLeave";
import { NotePage, type NoteTab } from "./noteTabPage";
import { areaField, areaOrNotes, NOTE_AREA_LABELS } from "@shared/notes/areas";

export const noteTabKind = defineTabKind<NoteTab>({
  id: "note",
  icon: StickyNote,
  badge: "ノート",
  label: (t) => pathTitle(t.path, areaOrNotes(t.area)),
  // 同じ番号のタスクはほかのプロジェクトにもあり、題（「0142 設計」など）では見分けられないので、プロジェクトの名前も出す
  hint: (t) => [currentProjectsIndex().projectName(t.projectId), `${NOTE_AREA_LABELS[areaOrNotes(t.area)]}: ${t.path}`].filter(Boolean).join(" · "),
  projectOf: (t) => t.projectId,
  // 開いたチャットを消したら閉じる（チャットごとの欄なので、欄ごと使われなくなる）。ノートのタブの右（notes）で開いたものはチャットなし
  ownerChatId: (t) => t.chatId,
  // 保存していない書きかけがあれば保存するかを聞く
  confirmClose: (t) => confirmLeaveNote(t.projectId, areaOrNotes(t.area), t.path),
  unsavedIn: (t) => (e) => e.key === noteDocKey(t.projectId, areaOrNotes(t.area), t.path),
  popout: (t) => ({ route: { kind: "note", projectId: t.projectId, ...areaField(areaOrNotes(t.area)), path: t.path, ...(t.chatId !== null ? { chatId: t.chatId } : {}) }, title: `${pathTitle(t.path, areaOrNotes(t.area))} — ノート` }),
  Page: NotePage,
});
