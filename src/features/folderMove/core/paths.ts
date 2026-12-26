// 画面の保存の付け替えに渡すもの（引っ越したプロジェクトの、前のパスといまのパス）。画面が起動のたびに印だけを聞き、覚えている印と違うときだけ全部を読む
import type { DatabaseSync } from "node:sqlite";
import type { FolderMoveMarks, FolderMovePaths } from "@shared/folderMove/types";
import { readMark } from "./marks";
import { readOldPlaces } from "./places";
import type { RecordFile } from "./record";
import { isUnitSettled, type MoveUnit } from "./units";

interface MovePathsDeps {
  db: DatabaseSync;
  /** 引っ越しの記録（引っ越しを流していない・読めなかったなら null） */
  record: RecordFile | null;
  /** 引っ越す単位（いまのプロジェクトと設定から集め直す） */
  units(): Promise<readonly MoveUnit[]>;
  chatIdsOf(projectId: number): number[];
}

export interface MovePaths {
  marks(): Promise<FolderMoveMarks>;
  paths(): Promise<FolderMovePaths>;
}

export function createMovePaths(d: MovePathsDeps): MovePaths {
  /** 動かし終えた単位のうち、動かしたものがあるもの */
  const isMoved = (record: RecordFile) => (unit: MoveUnit) => record.unit(unit.key) !== undefined && isUnitSettled(d.db, unit);
  /** 文を直し終えたときにも変わる印（ノートの指紋の組が増えるので、もう一度当ててもらう）。フォルダを行き来しただけでは変わらないように、いちばん新しい日時にする */
  const markOf = (projectId: number): string => {
    const mark = readMark(d.db, projectId);
    return `${mark?.folders ?? ""} ${Object.values(mark?.texts ?? {}).sort().at(-1) ?? ""}`;
  };
  return {
    async marks() {
      if (!d.record) return {};
      const moved = (await d.units()).filter(isMoved(d.record));
      return Object.fromEntries(moved.flatMap((u) => u.projects.map((p) => [String(p.id), markOf(p.id)])));
    },
    async paths() {
      const { record } = d;
      if (!record) return { projects: [], note_hashes: [] };
      const done = isMoved(record);
      const units = await d.units();
      const places = await readOldPlaces(units, record, done);
      const projects = units.filter(done).flatMap((unit) =>
        unit.projects.map((p) => ({
          id: p.id,
          mark: markOf(p.id),
          chat_ids: d.chatIdsOf(p.id),
          areas: places.areas.filter((a) => a.unit === unit && (a.projectId === null || a.projectId === p.id)).map((a) => ({ area: a.area, roots: a.spelled, moves: a.moves, pairs: a.pairs })),
        })),
      );
      return { projects, note_hashes: record.record.noteHashes ?? [] };
    },
  };
}
