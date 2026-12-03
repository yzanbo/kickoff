import { useEffect, useState } from "react";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { registerUnsaved, useUnsavedSurface } from "@/foundation/ui/document/unsaved";
import { useLatest } from "@/foundation/ui/hooks/useLatest";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { noteDocKey } from "@/features/notes/ui/noteLeave";
import { noteTitle } from "@/features/notes/ui/notePaths";

/**
 * 開いたファイルの見出しの題名（ノートは拡張子を除いた名前、ほかのファイルは名前のまま）と、⌘S で保存してから名前を変える流れ（ノートの NoteView とそのまま表示するファイルの NoteFileView で同じ）。
 * save: 中身を保存する（保存できたか。中身を書かないファイルは何もせず true）/ rename: 名前を変える（変えたあとのパス。変わらなければ null）。
 * 変えられたら onRenamed に変えたあとのパス（開いている側がパスを付け替える）。⌘⇧S・離れる前の確かめで題名の書き換えも数える
 * （中身の書きかけは useDocument が同じ key で未保存の登録簿に出すので、1 度だけ聞く）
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
  const [title, setTitle] = useState(savedTitle);
  useEffect(() => setTitle(savedTitle), [savedTitle]);
  const titleChanged = title.trim() !== "" && title.trim() !== savedTitle;
  // ⌘S・保存のボタン・⌘⇧S（すべて保存）: 中身を保存してから、題名が変わっていれば名前を変える（保存できたかを返す）
  const saveDoc = async () => {
    if (!(await save())) return false;
    if (!titleChanged) return true;
    const to = await rename(title.trim()).catch((e: unknown) => {
      reportFailure("名前を変えられませんでした")(e);
      return null;
    });
    if (to) onRenamed(to);
    return Boolean(to);
  };
  const savable = useLatest({ titleChanged, saveDoc });
  const surface = useUnsavedSurface("notes");
  useEffect(
    () => registerUnsaved({ key: noteDocKey(projectId, area, path), surface, title: baseName(path), dirty: () => savable.current.titleChanged, save: () => savable.current.saveDoc() }),
    [projectId, area, path, surface],
  );
  return { title, setTitle, savedTitle, titleChanged, saveDoc, saveNow: () => void saveDoc() };
}
