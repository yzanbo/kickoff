// 済んだことにする所のうち、フォルダを動かさないもの（ほかのノートのフォルダに変えただけ・ないまま済ませたフォルダの知らせ）
import type { DatabaseSync } from "node:sqlite";
import type { MovedArea } from "@shared/foundation/pathMoves";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { oldRecordings } from "@/features/meetingRecording/core/index";
import { dismissMissingFolder } from "@/features/notes/core/index";
import { isSettledAt, readMark, setAbsent, settleAt } from "./marks";
import type { AreaRecord, RecordFile } from "./record";
import { readTops } from "./tops";
import type { MoveUnit } from "./units";

/**
 * 済んだあとでほかのノートのフォルダに変えただけで、動かすものがないなら、そのフォルダも済んだことにする（true）。前の名前のフォルダがある・動かしている途中なら false。
 * フォルダが見つからないときは何も覚えない（消えたことは notes が知らせる）
 */
export async function settleChanged({ db, record, now }: { db: DatabaseSync; record: RecordFile; now(): number }, unit: MoveUnit): Promise<boolean> {
  if (!unit.projects.every((p) => readMark(db, p.id))) return false;
  const rec = record.unit(unit.key);
  if (rec && rec.phase !== "undone" && !(rec.phase === "moved" && rec.starts === 0)) return false;
  const { found, root } = await readTops(db, unit, true);
  if (found && !unit.projects.some((p) => isSettledAt(db, p.id, unit.key))) return false;
  if (root) for (const p of unit.projects) settleAt(db, p.id, unit.key, new Date(now()).toISOString());
  return true;
}

/** ないまま済ませたフォルダと、もともと録音のフォルダがなかった置き場は、消えた知らせも閉じたことにする（決めたばかりのこと・前からないものを知らせない） */
export function settleMissing(db: DatabaseSync, project: Project, areas: readonly AreaRecord[], missing: readonly string[]): void {
  for (const area of Object.keys(MOVED_ROOTS) as MovedArea[]) {
    for (const root of MOVED_ROOTS[area]) if (missing.includes(root.from)) dismissMissingFolder(db, project.id, area, root.to);
  }
  const lost = new Set(oldRecordings(db, { projectIds: [project.id], common: isCommonProject(project) }).map((r) => r.area));
  for (const { area, projectId, recordings } of areas) {
    if (recordings === null && lost.has(area) && (projectId === null || projectId === project.id)) dismissMissingFolder(db, project.id, area, RECORDING_NOTE_FOLDER);
  }
  setAbsent(db, project.id, false);
}
