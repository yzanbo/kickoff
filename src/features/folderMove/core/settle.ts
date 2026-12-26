// 済んだことにする所のうち、フォルダを動かさないもの（ほかのノートのフォルダに変えただけ・ないまま済ませたフォルダの知らせ）
import type { DatabaseSync } from "node:sqlite";
import type { MovedArea } from "@shared/foundation/pathMoves";
import { MOVED_ROOTS } from "@shared/folderMove/pathMap";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { oldRecordings } from "@/features/meetingRecording/core/index";
import { dismissMissingFolder } from "@/features/notes/core/index";
import { areTextsWaiting, readMark, setAbsent, settleAt } from "./marks";
import type { MoveScope } from "./moves";
import type { AreaRecord, RecordFile } from "./record";
import { hasRecords, readTops } from "./tops";
import { rootsOf, type MoveUnit, type UnitArea } from "./units";

interface SettleDeps {
  db: DatabaseSync;
  record: RecordFile;
  now(): number;
}

/**
 * 済んだあとでほかのノートのフォルダに変えただけで、動かすものがないなら、そのフォルダも済んだことにする（true）。open は、まだ誰も済ませていない置き場。
 * 前の名前のフォルダがある・動かしている途中・動かし終えた記録がある（DB を前の控えに戻したので、行を直す）なら false。
 * 覚えずに次の起動でも見直すもの: 見つからないフォルダ（消えたことは notes が知らせる）・タスクや録音の記録があるのに空のフォルダ（あとから前のノートを写し入れるかもしれない）
 */
export async function settleChanged({ db, record, now }: SettleDeps, unit: MoveUnit, open: readonly UnitArea[]): Promise<boolean> {
  if (!unit.projects.every((p) => readMark(db, p.id))) return false;
  const phase = record.unit(unit.key)?.phase;
  if (phase === "moving" || phase === "undoing") return false;
  const { found, root, empty } = await readTops(db, unit, open, true);
  // ノートのフォルダがなくても、AI に見せないノートの置き場に前の名前のフォルダがあれば動かす（残すと、止める側だけがそれを見つけて、止まったままになる）
  if (found) return false;
  if (!root) return true;
  if (phase === "moved") return false;
  for (const p of unit.projects) if (!(empty && hasRecords(db, p))) settleAt(db, p.id, { key: unit.key, roots: rootsOf(unit, p.id), now: new Date(now()).toISOString(), empty, textsDone: true, moved: false });
  return true;
}

/** 済んだことにする範囲 */
export interface Settled {
  /** 行を直したプロジェクト */
  projects: readonly Project[];
  /** ノートのフォルダに、済んだ印を付けるか */
  settle: boolean;
  /** ノートのフォルダに、決まった名前のフォルダが 1 つもない */
  empty: boolean;
}

/** 行を直したプロジェクトに、済んだ印を付ける（行と同じトランザクションの中で呼ぶ） */
export function settleMoved({ db, record, now }: SettleDeps, unit: MoveUnit, { projects, settle, empty, fresh, isMarked }: Settled & Pick<MoveScope, "fresh" | "isMarked">): void {
  const textsWaiting = fresh || areTextsWaiting(db, unit.key, record.unit(unit.key) !== undefined);
  for (const p of settle || fresh ? projects : []) {
    // ノートのフォルダがまだない・記録があるのに空（settleChanged と同じ）なら、そこは覚えない。AI に見せないノートの置き場は、動かしたので済んだことにする
    const skipsNotes = !settle || (empty && isMarked(p.id) && hasRecords(db, p));
    const roots = rootsOf(unit, p.id).filter((root) => !skipsNotes || root !== unit.key);
    // 前にほかのフォルダで済ませたプロジェクトの文は、そのときに直してある
    if (roots.length > 0) settleAt(db, p.id, { key: unit.key, roots, now: new Date(now()).toISOString(), empty, textsDone: !textsWaiting && !skipsNotes && isMarked(p.id), moved: true });
  }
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
