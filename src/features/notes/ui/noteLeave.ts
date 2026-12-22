// まだ保存していないノートを離れるときの確かめ（別のノートへ移る・右の欄のノートのタブを閉じる・名前を変える / 動かす / ゴミ箱に入れる前）。
// 開いているノート（useNoteDocument）は土台の未保存の登録簿に出ているので、ここはその中から選んで聞くだけ
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";
import { isUnder } from "@shared/foundation/path";
import { noteKeyPath, type NoteArea } from "@shared/notes/areas";

/** 開いているノートの見分け（未保存の登録簿の key・書きかけの保存のキー。AI に見せないノートは同じパスのふつうのノートと別） */
export const noteDocKey = (projectId: number, area: NoteArea, path: string) => `${projectId}:${noteKeyPath(area, path)}`;

/** 未保存の登録簿の file.root（作業場所のファイルと混ざらない名前。置き場ごと） */
export const noteFileRoot = (projectId: number, area: NoteArea) => (area === "notes" ? `notes:${projectId}` : `notes:${projectId}:${area}`);

/** そのノートを離れてよいか（どこで開いていても。書きかけがあれば保存するかを聞く。なければ聞かずに true） */
export const confirmLeaveNote = (projectId: number, area: NoteArea, path: string | null | undefined): Promise<boolean> =>
  path ? confirmLeave((e) => e.key === noteDocKey(projectId, area, path)) : Promise.resolve(true);

/** folder（ノート・フォルダ。"" はすべて）の中の、開いているノートを離れてよいか（名前を変える・動かす・ゴミ箱に入れる前） */
export const confirmLeaveNotesUnder = (projectId: number, area: NoteArea, folder: string): Promise<boolean> =>
  confirmLeave((e) => e.file?.root === noteFileRoot(projectId, area) && isUnder(e.file.path, folder));
