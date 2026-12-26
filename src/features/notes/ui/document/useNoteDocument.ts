import { useEffect } from "react";
import type { FileContent } from "@shared/foundation/fileTypes";
import { safeNoteName } from "@shared/notes/names";
import { notesApi } from "@/features/notes/ui/api";
import { ApiError } from "@/foundation/ui/api/http";
import { pathTitle } from "@/foundation/ui/pathNames";
import { errorText } from "@/foundation/ui/query";
import { useDocument } from "@/foundation/ui/document/useDocument";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/notes/ui/storage";
import { invalidateNoteList } from "@/features/notes/ui/store";
import { areaField, areaOrNotes, type NoteArea } from "@shared/notes/areas";
import { noteDocKey, noteFileRoot } from "@/features/notes/ui/noteLeave";
import { isNoteMoving, trackOpenNote } from "@/features/notes/ui/noteMoving";
import { renamedPath } from "@/features/notes/ui/notePaths";
import { noteAddonImpl } from "@/features/notes/ui/noteAddons";

/**
 * 開いているノート 1 つを文書の土台（useDocument）で開く。保存は ⌘S（と保存のボタン・⌘⇧S）だけで、書いている間は保存しない。
 * 書きかけは storage.settings.draft に残し（離れても・アプリを閉じても）、開き直したら未保存のまま戻す。離れる前の確かめは未保存の登録簿（noteLeave.ts）。
 * このノートが変わった知らせ（Kickoff の中でも、Finder・ほかのアプリでも）・ウィンドウに戻った・つなぎ直したときに新しさを確かめる（書きかけなら conflict）。
 * readOnly（見るだけの隠しファイル）は書きかけを残さず、残っていても戻さない（書けない部品に未保存の中身を出さない）
 */
export function useNoteDocument(projectId: number, area: NoteArea, path: string, readOnly = false) {
  const key = noteDocKey(projectId, area, path);
  const at = areaField(area);
  const doc = useDocument<FileContent>({
    key,
    source: {
      read: (signal) => notesApi("GET /api/projects/:projectId/note", { params: { projectId }, query: { path, ...at } }, { signal }),
      write: (content, hash) => notesApi("PUT /api/projects/:projectId/note", { params: { projectId }, body: { path, content, base_hash: hash, ...at } }),
    },
    // 欄の間で動かしている途中は元の場所を読み直さない（もうないので 404。タブを付け替えたら行き先のノートとして開き直す）
    refetchOn: { notes: (e) => e.project_id === projectId && areaOrNotes(e.area) === area && (e.path === null || e.path === path) && !isNoteMoving(projectId, area, path) },
    draft: readOnly ? undefined : storage.settings.draft,
    exit: "keep",
    // 書きかけを片付けたら登録先に知らせる（会議の録音が、書きかけに当て直すために残した後からの書き込みを消す）
    onSaved: () => noteAddonImpl().settled({ projectId, area, path }, null),
    onDiscarded: () => noteAddonImpl().settled({ projectId, area, path }, null),
    title: pathTitle(path, area),
    surface: "notes",
    file: { root: noteFileRoot(projectId, area), path },
  });
  // 欄の間で動かした印は、元の場所で開いていた文書がすべて外れるまで残す（noteMoving.ts）
  useEffect(() => trackOpenNote(projectId, area, path), [projectId, area, path]);
  return {
    ...doc,
    loadError: doc.file === undefined && doc.error ? errorText(doc.error) : null,
    // 書いたあとで、ノートがなくなった（保存する先がない）
    goneDirty: doc.file === undefined && doc.dirty && doc.error instanceof ApiError && doc.error.status === 404,
    /** 保存の失敗の文 */
    saveError: doc.base && doc.status === "error" ? errorText(doc.error) : null,
    /**
     * ノートの名前を変える（同じフォルダのまま）。書きかけは新しい名前のノートへ持っていく（開き直すと未保存のまま戻る）。
     * 変えたあとのパス（変わらなければ null）。同じ名前のノートがあれば失敗（409）
     */
    rename: async (name: string): Promise<string | null> => {
      const to = renamedPath(path, false, safeNoteName(name));
      const base = doc.base;
      const body = doc.text();
      if (to === path || !base) return null;
      // 書きかけは、名前を変える前に新しい名前で残す（残せないまま変えると、開き直したときに消える）
      const moved = storage.settings.draft(noteDocKey(projectId, area, to));
      const before = readSetting(moved);
      const dirty = body !== null && body !== base.content;
      if (dirty && !writeSetting(moved, { text: body, hash: base.hash })) throw new Error("本文の書きかけを残せません。先に本文を保存してください");
      try {
        await notesApi("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from: path, to, ...at } });
      } catch (e) {
        if (dirty) writeSetting(moved, before);
        throw e;
      }
      // 前の名前で書きかけを残さない
      doc.discard();
      invalidateNoteList(projectId, area);
      return to;
    },
  };
}
