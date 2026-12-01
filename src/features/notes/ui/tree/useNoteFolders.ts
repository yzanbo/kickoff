// ノートの木の開いているフォルダ（プロジェクトごとに 1 つの覚え。ノートのタブの木と入力欄の上の木で同じ覚えを読む）。
// AI に見せないノートの欄のフォルダも同じ覚えに noteKeyPath で入れる（動かしたときの付け替えを 1 か所で済ませるため）。
// 書くときはいつもいま覚えている値から（作る・開くのを待ったあとでも、待つ間に開け閉めしたものを戻さない）
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { isUnder } from "@shared/foundation/path";
import { noteKeyPath, noteOfKeyPath, type NoteArea } from "@shared/notes/areas";
import { storage } from "@/features/notes/ui/storage";
import { foldersShowing } from "./noteMoveModel";

/** 覚えのうち、その置き場のフォルダ（置き場のフォルダからの相対） */
const foldersIn = (stored: readonly string[], area: NoteArea) =>
  stored.flatMap((key) => {
    const at = noteOfKeyPath(key);
    return at.area === area && at.path !== "" ? [at.path] : [];
  });

export function useNoteFolders(projectId: number, area: NoteArea) {
  const key = storage.settings.openFolders(projectId);
  const [list] = useSetting(key);
  const write = (next: (now: readonly string[]) => string[]) => writeSetting(key, next(readSetting(key)));
  const keyOf = (path: string) => noteKeyPath(area, path);
  return {
    open: new Set(foldersIn(list, area)) as ReadonlySet<string>,
    toggle: (path: string) => write((now) => (now.includes(keyOf(path)) ? now.filter((p) => p !== keyOf(path)) : [...now, keyOf(path)])),
    expand: (paths: readonly string[]) => write((now) => [...new Set([...now, ...paths.map(keyOf)])]),
    /** すべて閉じる（もうないフォルダの覚えも外す。ほかの置き場の覚えは残す） */
    closeAll: () => write((now) => now.filter((p) => noteOfKeyPath(p).area !== area)),
    /** path とその中のフォルダを閉じる（ゴミ箱に入れたとき） */
    forget: (path: string) => write((now) => now.filter((p) => !isUnder(p, keyOf(path)))),
  };
}

/** そのノートを見せるよう親のフォルダを開く（部品の外から。ノートのタブを描く前に開くとき） */
export function revealNoteFolders(projectId: number, area: NoteArea, path: string) {
  const key = storage.settings.openFolders(projectId);
  writeSetting(key, [...new Set([...readSetting(key), ...foldersShowing(noteKeyPath(area, path))])]);
}
