// 引っ越す前のパス → いまのパス（置き場のフォルダからの相対）。コア（DB・ファイル）と画面（画面の保存）で同じに決める
import type { MovedArea } from "@shared/foundation/pathMoves";
import { OLD_RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/relocate";
import { RECORDING_NOTE_FOLDER } from "@shared/meetingRecording/transcript";
import { CANDIDATE_FOLDER, parseTaskFolder, SPEC_DIR, TASK_ROOT } from "@shared/tasks/names";
import { OLD_CANDIDATE_FOLDER, OLD_TASK_ROOT } from "@shared/tasks/oldNames";
import { movedInTask } from "@shared/tasks/relocate";
import { specialTarget } from "./special";

/** 置き場ごとの、いちばん上の古いフォルダ → いまのフォルダ */
export const MOVED_ROOTS: Record<MovedArea, readonly { from: string; to: string }[]> = {
  notes: [
    { from: OLD_TASK_ROOT, to: TASK_ROOT },
    { from: OLD_RECORDING_NOTE_FOLDER, to: RECORDING_NOTE_FOLDER },
  ],
  ai_hidden: [{ from: OLD_RECORDING_NOTE_FOLDER, to: RECORDING_NOTE_FOLDER }],
};

/** 1 つの置き場で動かしたもの（どれも置き場のフォルダからの相対） */
export interface AreaMoves {
  /** 名前を変えた手順（この順に当てる） */
  renames: readonly (readonly [from: string, to: string])[];
  /** 名前がぶつかって、古い場所に残したもの（中も） */
  kept: readonly string[];
}

export const NO_MOVES: AreaMoves = { renames: [], kept: [] };

// ディスクの名前は濁点を分けた形（NFD）のことがあり、DB と画面のパスと形が違うので、そろえて比べる
const same = (a: string, b: string): boolean => a === b || a.normalize("NFC") === b.normalize("NFC");

/** path が base そのものか、その中なら、base より後ろの部分（外なら null） */
function restIn(path: readonly string[], base: readonly string[]): readonly string[] | null {
  return base.length <= path.length && base.every((part, i) => same(part, path[i])) ? path.slice(base.length) : null;
}

/** タスクのフォルダの中のもの（rest。フォルダからの相対）の、決まった名前での場所（動かさないものは null）。kept は、その名前が使われていたときの場所 */
export function targetInTask(folder: string, rest: string): { to: string; kept: string } | null {
  const task = parseTaskFolder(folder.normalize("NFC"));
  if (task === null) return null;
  const special = specialTarget(task.number, rest);
  if (special !== null) return special === rest ? null : { to: special, kept: special };
  const [to] = movedInTask(rest, task.name, task.name);
  if (to === undefined) return null;
  const file = rest.slice(rest.lastIndexOf("/") + 1);
  // 仕様書の名前は変えない（頭の印（【済】など）が付いたままのものがあるので、タスクの名前に直さない）
  if (to.startsWith(`${SPEC_DIR}/`)) return { to: `${SPEC_DIR}/${file}`, kept: `${SPEC_DIR}/${file}` };
  return { to, kept: to.includes("/") ? `${to.slice(0, to.indexOf("/"))}/${file}` : to };
}

/** 動かしたときにもうなかったもの（ゴミ箱に入れたファイル・消したノート）の、名前の決まりだけで決める場所 */
function byName(area: MovedArea, path: string): string {
  const parts = path.split("/");
  const root = MOVED_ROOTS[area].find((r) => same(r.from, parts[0]));
  if (root) parts[0] = root.to;
  if (parts[0] !== TASK_ROOT || area !== "notes" || parts.length < 2) return parts.join("/");
  if (same(parts[1], OLD_CANDIDATE_FOLDER)) return [TASK_ROOT, CANDIDATE_FOLDER, ...parts.slice(2)].join("/");
  if (parts.length < 3) return parts.join("/");
  const target = targetInTask(parts[1], parts.slice(2).join("/"));
  return target ? `${TASK_ROOT}/${parts[1]}/${target.to}` : parts.join("/");
}

/** いまのパスの、引っ越す前の場所（動いていなければ同じパス） */
export function pathBefore(moves: AreaMoves, path: string): string {
  let parts: readonly string[] = path.split("/");
  for (const [from, to] of [...moves.renames].reverse()) {
    const rest = restIn(parts, to.split("/"));
    if (rest !== null) parts = [...from.split("/"), ...rest];
  }
  return parts.join("/");
}

/** 引っ越す前のパスの、いまの場所（動いていなければ同じパス。もういまの場所のパスに当てても変わらない） */
export function movedPath(area: MovedArea, moves: AreaMoves, path: string): string {
  const original = path.split("/");
  const isKept = (parts: readonly string[]) => moves.kept.some((k) => restIn(parts, k.split("/")) !== null);
  let parts: readonly string[] = original;
  let moved = false;
  for (const [from, to] of moves.renames) {
    const rest = restIn(parts, from.split("/"));
    if (rest === null) continue;
    parts = [...to.split("/"), ...rest];
    moved = true;
  }
  if (isKept(parts)) return moved ? parts.join("/") : path;
  const named = byName(area, parts.join("/"));
  return !moved && same(named, path) ? path : named;
}
