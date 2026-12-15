// ノートのタブの中身（種類の項目は noteTabKind.ts）
import type { PanelTab, TabPageProps } from "@/features/panel/ui";
import { useOpenedHere } from "@/features/palette/ui";
import { noteRecent } from "./noteRecent";
import { noteTabOf } from "./notePanel";
import { SideNote } from "./SideNote";
import { areaOrNotes } from "@shared/notes/areas";
import { useMainChat } from "@/features/chat/ui";

export type NoteTab = Extract<PanelTab, { kind: "note" }>;

// 名前を変えたら、新しい名前のノートのタブに置き換える（同じ位置のまま）。表に出ている間は ⌘K の「いま見ているもの」にし、出したら最近開いたものに覚える
export function NotePage({ tab: t, panel, visible }: TabPageProps<NoteTab>) {
  const area = areaOrNotes(t.area);
  const main = useMainChat();
  useOpenedHere(visible ? noteRecent(t.projectId, area, t.path) : null);
  return <SideNote projectId={t.projectId} area={area} path={t.path} chatId={t.chatId ?? main} onRenamed={(to) => panel.replaceTab(t.key, noteTabOf({ chatId: t.chatId, projectId: t.projectId, area, path: to }))} />;
}
