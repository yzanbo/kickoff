// ゴミ箱に入ったノートのタブを、このウィンドウのどの欄でも閉じる。書きかけのあるタブは残し（ノートの画面が、写すか捨てるかを選んでもらう）、書きかけがなくなったら閉じる
import type { NoteArea } from "@shared/notes/areas";
import { areaField, areaOrNotes } from "@shared/notes/areas";
import { ApiError } from "@/foundation/ui/api/http";
import { hasUnsaved, onUnsavedChange } from "@/foundation/ui/document/unsaved";
import { mapTabs } from "@/features/panel/ui";
import { notesApi } from "./api";
import { noteDocKey } from "./noteLeave";
import { trashedNoteTab } from "./notePanel";

// 書きかけがなくなるのを待っているノート（見分けごと。同じものを重ねて待たない）
const waiting = new Map<string, () => void>();

const isDirty = (key: string): boolean => hasUnsaved((e) => e.key === key);

export function closeTrashedNoteTabs(projectId: number, area: NoteArea, path: string): void {
  const close = trashedNoteTab(projectId, area, path);
  mapTabs("note", (t) => {
    if (close(t) !== null) return t;
    const key = noteDocKey(t.projectId, areaOrNotes(t.area), t.path);
    if (!isDirty(key)) return null;
    closeWhenClean(key, t.projectId, areaOrNotes(t.area), t.path);
    return t;
  });
}

function closeWhenClean(key: string, projectId: number, area: NoteArea, path: string): void {
  if (waiting.has(key)) return;
  const stop = onUnsavedChange(() => {
    if (isDirty(key)) return;
    waiting.delete(key);
    stop();
    void closeIfGone(projectId, area, path);
  });
  waiting.set(key, stop);
}

// 待っている間にゴミ箱から戻して保存したノートは、閉じない
async function closeIfGone(projectId: number, area: NoteArea, path: string): Promise<void> {
  const gone = await notesApi("GET /api/projects/:projectId/note", { params: { projectId }, query: { path, ...areaField(area) } }).then(
    () => false,
    (e: unknown) => e instanceof ApiError && e.status === 404,
  );
  if (gone) mapTabs("note", trashedNoteTab(projectId, area, path));
}
