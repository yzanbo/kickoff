import { isHiddenNotePath } from "@shared/notes/fileKinds";
import { safeNoteName } from "@shared/notes/names";
import { areaField, type NoteArea } from "@shared/notes/areas";
import { notesApi } from "@/features/notes/ui/api";
import { invalidateNoteList, useNoteList } from "@/features/notes/ui/store";
import { renamedPath } from "@/features/notes/ui/notePaths";
import { useNoteTitle } from "@/features/notes/ui/document/useNoteTitle";
import { noteFileVersion, noteRawUrl } from "./noteViewerModel";

/** 名前を変える（同じフォルダのまま。名前の付け方はノートの欄の木と同じ renamedPath）。変えたあとのパス（変わらなければ null）。同じ名前があれば失敗（409） */
async function renameNoteFile(projectId: number, area: NoteArea, path: string, name: string): Promise<string | null> {
  const to = renamedPath(path, false, safeNoteName(name));
  if (to === path) return null;
  await notesApi("POST /api/projects/:projectId/notes/move", { params: { projectId }, body: { from: path, to, ...areaField(area) } });
  invalidateNoteList(projectId, area);
  return to;
}

/**
 * そのまま表示するファイル 1 つの様子と操作: 読む URL（版付き）・一覧にあるか・題名と名前の変更（ノートと同じ ⌘S。隠しファイルは見るだけで変えられない）。
 * 版は一覧の時刻（noteFileVersion）。隠しファイルは隠しファイルも入れた一覧にだけある（見張りが隠しファイルの変更を知らせないので、その一覧は使い始め・ウィンドウに戻るたびに取り直す）。
 * save は名前を変える前に中身を保存する（中で直せる Excel。保存できたか。省けば中身は書かない）
 */
export function useNoteFile({
  projectId,
  area,
  path,
  onRenamed,
  save = async () => true,
}: {
  projectId: number;
  area: NoteArea;
  path: string;
  onRenamed: (path: string) => void;
  save?: () => Promise<boolean>;
}) {
  const hidden = isHiddenNotePath(path);
  const list = useNoteList(projectId, true, area, hidden);
  const { version, missing } = noteFileVersion(list.data?.entries, path);
  const title = useNoteTitle({ projectId, area, path, save, rename: (name) => renameNoteFile(projectId, area, path, name), onRenamed });
  return {
    ...title,
    readOnly: hidden,
    /** 一覧を読み終えた（読み終えるまでは版が分からないので描かない。描いてから版が付くと 2 度読むため） */
    loaded: list.data !== undefined,
    missing,
    url: noteRawUrl(location.origin, projectId, area, path, version),
  };
}
