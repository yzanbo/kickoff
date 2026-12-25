// 文の中の前のパスが、いまどこにあるかの引き方。動かし終えた単位の「前の場所 → いまの場所」と、いまのフォルダの中の一覧から作る
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NO_MOVES, movedPath, pathBefore, type AreaMoves } from "@shared/folderMove/pathMap";
import { areaBeforeOf, oldPathsOf, type OldPaths, type PathPair } from "@shared/folderMove/textPaths";
import { relocatedRecordingPaths } from "@shared/meetingRecording/relocate";
import { relocatedTaskPaths } from "@shared/tasks/relocate";
import { isInside } from "@/foundation/core/system/paths";
import { listFixed } from "./build";
import type { RecordFile } from "./record";
import type { TextPlaces } from "./textLinks";
import type { MoveUnit, UnitArea } from "./units";

/** 置き場 1 つの引き方 */
interface AreaPlace extends UnitArea {
  unit: MoveUnit;
  moves: AreaMoves;
  pairs: PathPair[];
  paths: OldPaths;
  /** 文の中に書かれるかもしれない、置き場のフォルダの書き方（~ で始まるものも） */
  spelled: string[];
  /** いまの相対のパスの、引っ越す前のパス */
  before(rel: string): string;
  /** 引っ越す前の相対のパスの、いまの場所の候補（先に当てる順） */
  movedTo(rel: string): string[];
}

export interface OldPlaces {
  areas: readonly AreaPlace[];
  /** その置き場のノートの文を直すときの引き方 */
  textPlaces(at: AreaPlace): TextPlaces;
  /** プロジェクトの文（DB にあるもの）を直すときの引き方（null = どのプロジェクトのものとも決まらない文。絶対パスだけを直す） */
  projectPlaces(projectId: number | null): TextPlaces;
  /** プロジェクトのノートのフォルダ（決めていない・まだ動かしていないなら null） */
  rootOf(projectId: number | null): string | null;
}

async function readArea(unit: MoveUnit, area: UnitArea, record: RecordFile, done: boolean): Promise<AreaPlace> {
  const saved = done ? record.unit(unit.key)?.areas.find((r) => r.area === area.area && r.root === area.root) : undefined;
  const moves = saved?.moves ?? NO_MOVES;
  const pairs = saved ? (await listFixed(area.area, area.root)).map((e): PathPair => [pathBefore(moves, e.path), e.path]) : [];
  const paths = oldPathsOf(pairs);
  const home = os.homedir();
  const roots = [area.root, ...area.aliases];
  return {
    ...area,
    unit,
    moves,
    pairs,
    paths,
    spelled: [...roots, ...roots.filter((root) => isInside(home, root)).map((root) => `~${root.slice(home.length)}`)],
    before: (rel) => pathBefore(moves, rel),
    movedTo: (rel) => {
      if (!saved) return [rel];
      const tasks = area.area === "notes" ? relocatedTaskPaths(rel, paths.folderOf) : [];
      return [movedPath(area.area, moves, rel), ...tasks, ...relocatedRecordingPaths(rel)];
    },
  };
}

/** done は、もう動かし終えた単位か（まだの単位を指すパスは、前の名前のまま届くので変えない） */
export async function readOldPlaces(units: readonly MoveUnit[], record: RecordFile, done: (unit: MoveUnit) => boolean): Promise<OldPlaces> {
  const areas: AreaPlace[] = [];
  for (const unit of units) for (const area of unit.areas) areas.push(await readArea(unit, area, record, done(unit)));
  // 置き場の中に別の置き場があるときは、内側のものとして引く
  const roots = areas.flatMap((area) => [area.root, ...area.aliases].map((root) => ({ root, area }))).sort((a, b) => b.root.length - a.root.length);
  const seen = new Map<string, boolean>();
  const shared: Omit<TextPlaces, "own"> = {
    exists(target) {
      const known = seen.get(target);
      if (known !== undefined) return known;
      const found = fs.existsSync(target);
      seen.set(target, found);
      return found;
    },
    movedTo(target) {
      const at = roots.find(({ root }) => target !== root && isInside(root, target));
      if (!at) return [target];
      const rel = path.relative(at.root, target).split(path.sep).join("/");
      return at.area.movedTo(rel).map((to) => path.join(at.root, to));
    },
    areaBefore: areaBeforeOf(areas.flatMap((a) => a.spelled.map((root) => ({ root, paths: a.paths })))),
  };
  const notesOf = (unit: MoveUnit) => areas.filter((a) => a.unit === unit && a.area === "notes");
  const unitOf = (projectId: number | null) => units.find((u) => done(u) && u.projects.some((p) => p.id === projectId));
  return {
    areas,
    // AI に見せないノートの相対のパスは、そのノートの置き場から先に引く
    textPlaces: (at) => ({ ...shared, own: [...new Set([at, ...notesOf(at.unit)])].map((a) => a.paths) }),
    projectPlaces(projectId) {
      const unit = unitOf(projectId);
      return { ...shared, own: unit ? notesOf(unit).map((a) => a.paths) : [] };
    },
    rootOf: (projectId) => unitOf(projectId)?.key ?? null,
  };
}
