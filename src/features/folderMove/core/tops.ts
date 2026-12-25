// 単位の中に前の名前のフォルダがあるか・DB の記録にあるはずのものが見つからないかを、実物から決める（外れているディスクを「何もない」と取り違えない）
import fs from "node:fs/promises";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { OLD_RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/relocate";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { parseTaskFolder, TASK_ROOT } from "@shared/tasks/names";
import { OLD_TASK_ROOT } from "@shared/tasks/oldNames";
import { realPathLoose } from "@/foundation/core/system/paths";
import { hasChatsIn } from "@/features/chat/core/index";
import { oldRecordings } from "@/features/meetingRecording/core/index";
import { hasClosedCandidates, taskNumbers } from "@/features/tasks/core/index";
import { fixedTops } from "./build";
import type { MoveUnit } from "./units";

export interface UnitTops {
  /** 前の名前のフォルダがある */
  found: boolean;
  /** DB には記録があるのに見つからない、前の名前のフォルダ */
  missing: string[];
  /** ノートのフォルダそのものがある */
  root: boolean;
  /** 決まった名前のフォルダの実体（リンクなら、指す先） */
  reals: string[];
}

const exists = (p: string): Promise<boolean> => fs.stat(p).then(() => true, () => false);

/** 前の名前のフォルダの中にあったはずのものを指す記録が、DB にあるか（ノートのフォルダごと見つからないときに、まだ何も作っていないプロジェクトと分ける） */
export const hasOldTraces = (db: DatabaseSync, ids: { projectIds: readonly number[]; common: boolean }): boolean =>
  ids.projectIds.some((id) => taskNumbers(db, id).length > 0 || hasClosedCandidates(db, id) || hasChatsIn(db, id, [OLD_TASK_ROOT, OLD_RECORDING_NOTE_FOLDER])) || oldRecordings(db, ids).length > 0;

/**
 * settled は、この単位を前に動かし終えた記録があるか。なければ、新しい名前のフォルダがあるだけでは信じず、中に記録のものが 1 つでもあるかまで見る
 * （前の名前のフォルダが見つからない間に、新しい名前の空のフォルダができていることがある）
 */
export async function readTops(db: DatabaseSync, unit: MoveUnit, settled: boolean): Promise<UnitTops> {
  const tops = await Promise.all(unit.areas.map(async (area) => ({ area, ...(await fixedTops(area.area, area.root)) })));
  const names = new Set(tops.flatMap((t) => [...t.old, ...t.now]).map((n) => n.normalize("NFC")));
  const ids = { projectIds: unit.projects.map((p) => p.id), common: unit.common };
  const root = await exists(unit.key);
  const missing: string[] = [];

  const numbers = new Set(ids.projectIds.flatMap((id) => taskNumbers(db, id)));
  const hasTaskNow = async () => (await fs.readdir(path.join(unit.key, TASK_ROOT))).some((name) => numbers.has(parseTaskFolder(name.normalize("NFC"))?.number ?? -1));
  if (numbers.size > 0 && !names.has(OLD_TASK_ROOT) && !(names.has(TASK_ROOT) && (settled || (await hasTaskNow())))) missing.push(OLD_TASK_ROOT);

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
  return {
    found: tops.some((t) => t.old.length > 0),
    missing,
    root,
    reals: tops.flatMap((t) => [...t.old, ...t.now].map((name) => realPathLoose(path.join(t.area.root, name)))),
  };
}
