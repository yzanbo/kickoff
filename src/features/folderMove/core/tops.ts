// 単位の中に前の名前のフォルダがあるか・DB の記録にあるはずのものが見つからないかを、実物から決める（外れているディスクを「何もない」と取り違えない）
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { OLD_RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/relocate";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { isCommonProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { TASK_ROOT } from "@shared/tasks/names";
import { OLD_TASK_ROOT } from "@shared/tasks/oldNames";
import { hasChatsIn } from "@/features/chat/core/index";
import { hasRecordings, oldRecordings } from "@/features/meetingRecording/core/index";
import { hasClosedCandidates, taskFolders } from "@/features/tasks/core/index";
import { fixedTops } from "./fixedTops";
import { readMark } from "./marks";
import { realPathOf, type MoveUnit, type UnitArea } from "./units";

export interface UnitTops {
  /** まだ済んでいない置き場に、前の名前のフォルダがある */
  found: boolean;
  /** DB には記録があるのに見つからない、前の名前のフォルダ */
  missing: string[];
  /** ノートのフォルダそのものがある */
  root: boolean;
  /** ノートのフォルダに、決まった名前のフォルダが 1 つもない（ノートのフォルダがないときも） */
  empty: boolean;
  /** まだ済んでいない置き場の、決まった名前のフォルダの実体（リンクなら、指す先） */
  reals: string[];
}

export const exists = (p: string): Promise<boolean> => fs.stat(p).then(() => true, () => false);

/** ノートのフォルダの、前の名前のフォルダの中にあったはずのものを指す記録が、DB にあるか（AI に見せないノートの録音は、別の場所なので数えない。ノートのフォルダごと見つからないときに、まだ何も作っていないプロジェクトと分ける） */
export const hasOldTraces = (db: DatabaseSync, ids: { projectIds: readonly number[]; common: boolean }): boolean =>
  ids.projectIds.some((id) => taskFolders(db, id).length > 0 || hasClosedCandidates(db, id) || hasChatsIn(db, id, [OLD_TASK_ROOT, OLD_RECORDING_NOTE_FOLDER])) || oldRecordings(db, ids).some((r) => r.area === "notes");

/** タスクか録音の記録があるか（あるのにノートのフォルダが空なら、これから前のノートを写し入れるかもしれない） */
export const hasRecords = (db: DatabaseSync, project: Project): boolean => taskFolders(db, project.id).length > 0 || hasRecordings(db, { projectIds: [project.id], common: isCommonProject(project) });

/**
 * open は、まだ誰も済ませていない置き場。settled は、この単位を前に動かし終えた記録があるか。なければ、新しい名前のフォルダがあるだけでは信じず、中に記録のものが 1 つでもあるかまで見る
 * （前の名前のフォルダが見つからない間に、新しい名前の空のフォルダができていることがある）
 */
export async function readTops(db: DatabaseSync, unit: MoveUnit, open: readonly UnitArea[], settled: boolean): Promise<UnitTops> {
  const tops = await Promise.all(unit.areas.map(async (area) => ({ area, ...(await fixedTops(area.area, area.root)) })));
  const names = new Set(tops.flatMap((t) => [...t.old, ...t.now]).map((n) => n.normalize("NFC")));
  // 前にほかのフォルダで済ませたプロジェクトの分は、足りなくても待たない（消えたフォルダとして notes が知らせる）
  const waiting = unit.projects.filter((p) => !readMark(db, p.id));
  const ids = { projectIds: waiting.map((p) => p.id), common: waiting.some(isCommonProject) };
  const root = await exists(unit.key);
  const missing: string[] = [];

  // 番号だけで比べると、ほかのプロジェクトが作った同じ番号のタスクを、見失ったタスクと取り違える
  const folders = new Set(ids.projectIds.flatMap((id) => taskFolders(db, id)).map((f) => f.normalize("NFC")));
  const hasTaskNow = async () => (await fs.readdir(path.join(unit.key, TASK_ROOT))).some((name) => folders.has(name.normalize("NFC")));
  if (folders.size > 0 && !names.has(OLD_TASK_ROOT) && !(names.has(TASK_ROOT) && (settled || (await hasTaskNow())))) missing.push(OLD_TASK_ROOT);

  const recordings = oldRecordings(db, ids);
  const nowPathOf = ({ area, projectId, path: rel }: (typeof recordings)[number]) => {
    const at = unit.areas.find((a) => a.area === area && (area === "notes" || a.projectId === projectId));
    return at ? path.join(at.root, RECORDING_NOTE_FOLDER, rel.slice(rel.indexOf("/") + 1)) : null;
  };
  const hasRecordingNow = async () => {
    for (const recording of recordings) {
      const at = nowPathOf(recording);
      if (at !== null && (await exists(at))) return true;
    }
    return false;
  };
  if (recordings.length > 0 && !names.has(OLD_RECORDING_NOTE_FOLDER) && !(names.has(RECORDING_NOTE_FOLDER) && (settled || (await hasRecordingNow())))) missing.push(OLD_RECORDING_NOTE_FOLDER);

  // 番号の付いたタスクがなくても、タスク候補やノートのチャットが残っていれば、フォルダごと見失っている
  if (!root && missing.length === 0 && hasOldTraces(db, ids)) missing.push(OLD_TASK_ROOT);
  const waitingTops = tops.filter((t) => open.includes(t.area));
  return {
    found: waitingTops.some((t) => t.old.length > 0),
    missing,
    root,
    empty: tops.every((t) => t.area.area !== "notes" || t.old.length + t.now.length === 0),
    reals: waitingTops.flatMap((t) => [...t.old, ...t.now].map((name) => realPathOf(path.join(t.area.root, name)))),
  };
}
