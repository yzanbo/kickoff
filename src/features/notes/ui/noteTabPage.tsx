// ノートのタブの中身（種類の項目は noteTabKind.ts）
import type { PanelTab, TabPageProps } from "@/features/panel/ui";
import { noteTabOf } from "./notePanel";
import { SideNote } from "./SideNote";
import { areaOrNotes } from "@shared/notes/areas";

export type NoteTab = Extract<PanelTab, { kind: "note" }>;

// 名前を変えたら、新しい名前のノートのタブに置き換える（同じ位置のまま）
export const NotePage = ({ tab: t, panel }: TabPageProps<NoteTab>) => (
  <SideNote projectId={t.projectId} area={areaOrNotes(t.area)} path={t.path} chatId={t.chatId} onRenamed={(to) => panel.replaceTab(t.key, noteTabOf({ chatId: t.chatId, projectId: t.projectId, area: areaOrNotes(t.area), path: to }))} />
);
