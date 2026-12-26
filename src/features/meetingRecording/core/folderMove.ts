// フォルダの引っ越し（features/folderMove）が呼ぶ、自分の表のパスの付け替え（引っ越しのプログラムと一緒に消す）
import type { DatabaseSync } from "node:sqlite";
import type { MovedArea, PathMoves } from "@shared/foundation/pathMoves";
import { OLD_RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/relocate";

interface Row {
  id: number;
  project_id: number | null;
  place: string;
  note_path: string;
}

/** この組の置き場のものか（共通のノートの録音は、プロジェクトの ID を持たない） */
const inUnit = (row: Row, moves: Pick<PathMoves, "projectIds" | "common">): boolean => (row.project_id === null ? moves.common : moves.projectIds.includes(row.project_id));
const areaOf = (row: Row): MovedArea => (row.place === "hidden" ? "ai_hidden" : "notes");
const rowsOf = (db: DatabaseSync, where = ""): Row[] => db.prepare(`SELECT id, project_id, place, note_path FROM meeting_recordings ${where}`).all() as unknown as Row[];

/** 録音のノートの場所。フォルダはあるのにノートがない録音は、前に消したものなので「ゴミ箱に入れた」印を付ける（付けないと、フォルダが消えたと知らせてしまう） */
export function moveRecordingPaths(db: DatabaseSync, moves: PathMoves): void {
  const update = db.prepare("UPDATE meeting_recordings SET note_path = ? WHERE id = ?");
  const gone = db.prepare("UPDATE meeting_recordings SET trashed = 1 WHERE id = ?");
  for (const row of rowsOf(db)) {
    if (!inUnit(row, moves)) continue;
    const to = moves.rel(areaOf(row), row.project_id, row.note_path);
    if (to !== row.note_path) update.run(to, row.id);
    if (moves.hasRecording(areaOf(row), row.project_id, to) === false) gone.run(row.id);
  }
}

/** 前の名前の録音のフォルダの中の録音（ゴミ箱に入れたものを除く。path は置き場のフォルダからの相対） */
export const oldRecordings = (db: DatabaseSync, moves: Pick<PathMoves, "projectIds" | "common">): { area: MovedArea; projectId: number | null; path: string }[] =>
  rowsOf(db, "WHERE trashed = 0")
    .filter((row) => inUnit(row, moves) && row.note_path.normalize("NFC").startsWith(`${OLD_RECORDING_NOTE_FOLDER}/`))
    .map((row) => ({ area: areaOf(row), projectId: row.project_id, path: row.note_path }));

/** 録音の記録があるか（ゴミ箱に入れたものを除く。前の名前のフォルダのものに限らない） */
export const hasRecordings = (db: DatabaseSync, moves: Pick<PathMoves, "projectIds" | "common">): boolean => rowsOf(db, "WHERE trashed = 0").some((row) => inUnit(row, moves));
