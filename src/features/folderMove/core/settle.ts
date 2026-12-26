// 済んだことにする所のうち、フォルダを動かさないもの（ほかのノートのフォルダに変えただけ・ないまま済ませたフォルダの知らせ）
import type { DatabaseSync } from "node:sqlite";
import type { MovedArea } from "@shared/foundation/pathMoves";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { oldRecordings } from "@/features/meetingRecording/core/index";
import { dismissMissingFolder } from "@/features/notes/core/index";
import { readMark, setAbsent, settleAt } from "./marks";
import type { AreaRecord, RecordFile } from "./record";
import { hasRecords, readTops } from "./tops";
import { rootsOf, type MoveUnit, type UnitArea } from "./units";

/**
 * 済んだあとでほかのノートのフォルダに変えただけで、動かすものがないなら、そのフォルダも済んだことにする（true）。open は、まだ誰も済ませていない置き場。
 * 前の名前のフォルダがある・動かしている途中・動かし終えた記録がある（DB を前の控えに戻したので、行を直す）なら false。
 * 覚えずに次の起動でも見直すもの: 見つからないフォルダ（消えたことは notes が知らせる）・タスクや録音の記録があるのに空のフォルダ（あとから前のノートを写し入れるかもしれない）
 */
export async function settleChanged({ db, record, now }: { db: DatabaseSync; record: RecordFile; now(): number }, unit: MoveUnit, open: readonly UnitArea[]): Promise<boolean> {
  if (!unit.projects.every((p) => readMark(db, p.id))) return false;
  const phase = record.unit(unit.key)?.phase;
  if (phase === "moving" || phase === "undoing") return false;
  const { found, root, empty } = await readTops(db, unit, open, true);
  if (!root) return true;
  if (found || phase === "moved") return false;
  for (const p of unit.projects) if (!(empty && hasRecords(db, p))) settleAt(db, p.id, unit.key, rootsOf(unit, p.id), new Date(now()).toISOString());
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
  setAbsent(db, project.id, null);
}
