// タスクの置き場の中の名前の読み替え（本当の名前は英語、画面の名前は日本語。形は @shared/foundation/pathNames）。
// 決まった場所にあるときだけ読み替える（ほかの場所の同じ名前は、利用者のフォルダとしてそのまま見せる）。番号はパスから取り、DB は見ない
import { formatTaskNumber } from "@shared/chat/chatTask";
import type { PathNaming } from "@shared/foundation/pathNames";
import { baseName } from "@shared/foundation/path";
import { CANDIDATE_FOLDER, DESIGN_DIR, DESIGN_FILE, parseTaskFolder, REVIEW_DIRS, reviewRoundOf, SPEC_DIR, TASK_ROOT } from "./names";
import { REVIEW_SIDE_LABELS, REVIEW_SIDES, type ReviewSide } from "./reviews";

/** タスクの置き場そのものの画面の名前 */
export const TASK_ROOT_LABEL = "_タスク";
/** タスク候補のフォルダの画面の名前 */
export const CANDIDATE_FOLDER_LABEL = "_タスク候補";

/** タスクのフォルダのすぐ下の決まったフォルダと、画面の名前（AI に伝える対応の表にも使う） */
export const TASK_DIR_LABELS: readonly { dir: string; label: string }[] = [
  { dir: SPEC_DIR, label: "_仕様書" },
  { dir: DESIGN_DIR, label: "_設計" },
  { dir: REVIEW_DIRS.spec, label: `_${REVIEW_SIDE_LABELS.spec}` },
  { dir: REVIEW_DIRS.impl, label: `_${REVIEW_SIDE_LABELS.impl}` },
];

/** 番号付きのタスクのフォルダの中のもの（dir はすぐ下の名前、rest はその中の相対。dir そのものなら rest は ""。タスクのフォルダの外なら null） */
function inTask(path: string): { number: number; dir: string; rest: string } | null {
  const [root, folder, dir, ...rest] = path.split("/");
  if (root !== TASK_ROOT || !folder || !dir) return null;
  const parsed = parseTaskFolder(folder);
  return parsed && { number: parsed.number, dir, rest: rest.join("/") };
}

const sideOfDir = (dir: string): ReviewSide | null => REVIEW_SIDES.find((side) => REVIEW_DIRS[side] === dir) ?? null;

/** レビューのファイルの「2 回目」（回の番号のないファイルは null） */
function roundLabelOf(rest: string, side: ReviewSide): string | null {
  const round = reviewRoundOf(rest, side);
  return round === null ? null : `${round} 回目`;
}

export const taskPathNaming: PathNaming = {
  label(path) {
    if (path === TASK_ROOT) return TASK_ROOT_LABEL;
    if (path === `${TASK_ROOT}/${CANDIDATE_FOLDER}`) return CANDIDATE_FOLDER_LABEL;
    const at = inTask(path);
    if (at === null) return null;
    if (at.rest === "") return TASK_DIR_LABELS.find(({ dir }) => dir === at.dir)?.label ?? null;
    const side = sideOfDir(at.dir);
    return side === null ? null : roundLabelOf(at.rest, side);
  },
  title(path) {
    const at = inTask(path);
    if (at === null || at.rest === "") return null;
    const number = formatTaskNumber(at.number);
    if (at.dir === DESIGN_DIR) return `${at.dir}/${at.rest}` === DESIGN_FILE ? `${number} 設計` : `${number} 設計: ${baseName(at.rest)}`;
    const side = sideOfDir(at.dir);
    if (side === null) return null;
    const round = roundLabelOf(at.rest, side);
    return `${number} ${REVIEW_SIDE_LABELS[side]}${round === null ? `: ${baseName(at.rest)}` : ` ${round}`}`;
  },
};
