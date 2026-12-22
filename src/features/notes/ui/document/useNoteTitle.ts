import { useEffect, useRef, useState } from "react";
import { stampOf } from "@shared/foundation/leave";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { registerUnsaved, useUnsavedSurface, type SaveResult } from "@/foundation/ui/document/unsaved";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { noteDocKey } from "@/features/notes/ui/noteLeave";
import { noteTitle } from "@/features/notes/ui/notePaths";

/**
 * 開いたファイルの見出しの題名（ノートは拡張子を除いた名前、ほかのファイルは名前のまま）と、⌘S で保存してから名前を変える流れ（ノートの NoteView とそのまま表示するファイルの NoteFileView で同じ）。
 * save: 中身を保存する（保存できたか。中身を書かないファイルは何もせず true）/ rename: 名前を変える（変えたあとのパス。変わらなければ null）。
 * 変えられたら onRenamed に変えたあとのパス（開いている側がパスを付け替える）。⌘⇧S・離れる前の確かめで題名の書き換えも数える
 * （中身の書きかけは useDocument が同じ key で未保存の登録簿に出すので、1 度だけ聞く。確かめは中身 → 題名の順に保存するので、ここで出す保存は題名だけを変える。
 * 中身を残したまま題名だけを変えたら、書きかけは rename が新しい名前へ移す）。題名の書き換えは控えに残らない
 */
export function useNoteTitle({
  projectId,
  area,
  path,
  save,
  rename,
  onRenamed,
}: {
  projectId: number;
  area: NoteArea;
  path: string;
  save: () => Promise<boolean>;
  rename: (name: string) => Promise<string | null>;
  onRenamed: (path: string) => void;
}) {
  const savedTitle = noteTitle(path);
  // 書いている題名（別のファイルへ移った・名前を変えたら、そのファイルの題名に入れ直す）
  const [title, setTitleState] = useState(savedTitle);
  // 名前を変えた・捨てた題名（描き直しを待たずに、書きかけでないと答える）
  const settled = useRef<string | null>(null);
  const setTitle = (next: string) => {
    settled.current = null;
    setTitleState(next);
  };
  useEffect(() => setTitleState(savedTitle), [savedTitle]);
  const titleChanged = title.trim() !== "" && title.trim() !== savedTitle;
  /** 題名が変わっていれば名前を変える（変えられたかを返す） */
  const saveTitle = async (): Promise<boolean> => {
    if (!titleChanged) return true;
    const to = await rename(title.trim()).catch((e: unknown) => {
      reportFailure("名前を変えられませんでした")(e);
      return null;
    });
    if (!to) return false;
    settled.current = title;
    onRenamed(to);
    return true;
  };
  // ⌘S・保存のボタン: 中身を保存してから、題名が変わっていれば名前を変える（保存できたかを返す）
  const saveDoc = async () => (await save()) && saveTitle();
  const savable = useLatest({ title, savedTitle, titleChanged, saveTitle });
  const surface = useUnsavedSurface("notes");
  useEffect(
    () =>
      registerUnsaved({
        key: noteDocKey(projectId, area, path),
        surface,
        title: baseName(path),
        dirty: () => savable.current.titleChanged && savable.current.title !== settled.current,
        save: async (): Promise<SaveResult> => ((await savable.current.saveTitle()) ? { ok: true, hash: null } : { ok: false }),
        discard: () => {
          const { title: written, savedTitle: saved } = savable.current;
          settled.current = written;
          setTitleState(saved);
          return () => setTitle(written);
        },
        stamp: () => stampOf(savable.current.title.trim()),
        step: "name",
        exit: "ask",
        kept: () => false,
      }),
    [projectId, area, path, surface],
  );
  return { title, setTitle, savedTitle, titleChanged, saveDoc, saveNow: () => void saveDoc() };
}
