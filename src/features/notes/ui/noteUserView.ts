// AI の get_user_view に返すノートの説明（右の欄のタブと別ウィンドウで同じ）。
// AI に見せないノートは名前にも中身が出ることがあるので、開いていることだけを返す（名前・選んでいる文は渡さない）
import { aiHiddenNoteView, describePopout, describeTab, noteView } from "@/features/userView/ui";
import type { UserViewTab } from "@shared/userView/types";
import { areaOrNotes, readNoteArea, type NoteArea } from "@shared/notes/areas";

/** 置き場とパスのノートの説明 */
export const noteUserView = (projectId: number, area: NoteArea, path: string): UserViewTab => (area === "ai_hidden" ? aiHiddenNoteView(projectId) : noteView(projectId, path));

/** ノートのタブの説明（選んでいる文は NoteView が置く。AI に見せないノートでは置かない） */
export const noteTabUserView = describeTab("note", (t) => noteUserView(t.projectId, areaOrNotes(t.area), t.path));

/** ノートの別ウィンドウの説明（URL の area は外から来た値として読む） */
export const notePopoutUserView = describePopout("note", (r) => noteUserView(r.projectId, readNoteArea(r.area), r.path));

/** 資料のウィンドウの説明（開いているノートは、タブの欄のペインごとに collect が説明する） */
export const docsPopoutUserView = describePopout("docs", (r) => ({ kind: "page", label: "資料のウィンドウ", project_id: r.projectId }));
