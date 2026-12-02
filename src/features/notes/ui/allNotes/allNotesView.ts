// notes が「全」の画面の表（allViews）に出す画面: 全ノート（URL は #/notes。アイコンはプロジェクトの「ノート」の画面と同じ）。
// 開いているノートの書きかけは、ほかの画面へ移る前に聞く（unsavedSurface）
import { StickyNote } from "lucide-react";
import type { Route } from "@/foundation/ui/navigation/router";
import { lazyPart } from "@/foundation/ui/points";
import type { AllViewDef } from "@/features/projects/ui";

export const ALL_NOTES_ROUTE = { name: "allView", id: "notes" } as const satisfies Route;

/** 全ノートの画面か */
export const isAllNotesRoute = (route: Route): boolean => route.name === "allView" && route.id === ALL_NOTES_ROUTE.id;

export const allNotesView: AllViewDef = {
  id: ALL_NOTES_ROUTE.id,
  label: "全ノート",
  icon: StickyNote,
  order: 20,
  defaultShown: true,
  unsavedSurface: "all-notes",
  Page: lazyPart(() => import("@/features/notes/ui/allNotes/AllNotesPage").then((m) => ({ default: m.AllNotesPage }))),
};
