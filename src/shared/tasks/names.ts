// タスクの置き場の名前の決まり（ノートのフォルダの「タスク/」の中に、タスク候補と「番号_名前」のフォルダ）。コア・画面・AI のツールで同じに読む
import { formatTaskNumber, type TaskState } from "@shared/chat/chatTask";
import { baseName } from "@shared/foundation/path";
import { safeNoteName } from "@shared/notes/names";

/** ノートのフォルダの中のタスクの置き場 */
export const TASK_ROOT = "タスク";
/** タスクの置き場の中のタスク候補（候補の .md を置く。中のフォルダは見出し） */
export const CANDIDATE_FOLDER = "タスク候補";
/** タスクのフォルダの控え（DB の管理の情報の写し。「.」で始めて、ノートの一覧と見張りに出さない） */
export const TASK_BACKUP_FILE = ".kickoff-task.json";
/** タスク候補の状態の控え（タスク候補の直下） */
export const CANDIDATE_BACKUP_FILE = ".kickoff-candidate.json";

/** 名前の頭の印と、取り込むときに読む状態（取り込むと名前から外す。【仕様済】は仕様が決まって実装を待っているので実装待ち） */
export const TASK_MARKS: readonly { mark: string; state: TaskState }[] = [
  { mark: "【仕様済】", state: "impl_waiting" },
  { mark: "【済】", state: "done" },
  { mark: "【取消】", state: "cancelled" },
];

/** 番号付きのフォルダの名前（4 桁以上の番号・「_」・名前） */
const TASK_FOLDER = /^(\d{4,})_(.+)$/;

/** フォルダの名前を番号と名前に分ける（番号付きでなければ null = タスクでないフォルダ） */
export function parseTaskFolder(folder: string): { number: number; name: string } | null {
  const m = TASK_FOLDER.exec(folder);
  if (!m) return null;
  const number = Number(m[1]);
  return Number.isSafeInteger(number) && number >= 1 ? { number, name: m[2] } : null;
}

/** フォルダの名前からタスクの名前（番号より後ろ。番号がなければ名前のまま） */
export const taskNameOf = (folder: string): string => parseTaskFolder(folder)?.name ?? folder;

/** 名前の頭の印を読んで外す（印だけの名前は外さない） */
export function stripTaskMark(name: string): { name: string; mark: TaskState | null } {
  for (const { mark, state } of TASK_MARKS) {
    if (!name.startsWith(mark)) continue;
    const rest = name.slice(mark.length).trim();
    if (rest) return { name: rest, mark: state };
  }
  return { name, mark: null };
}

/** タスクのフォルダの名前 */
export const taskFolderName = (number: number, name: string): string => `${formatTaskNumber(number)}_${name}`;

/** タスクの名前に使える形（ファイル名に使えない文字を置き換える。空なら null） */
export function safeTaskName(name: string): string | null {
  return name.trim() ? safeNoteName(name) : null;
}

/** タスクのフォルダの、ノートのフォルダからの相対パス（rest を書けば、その中のもの） */
export const taskFolderPath = (folder: string, rest?: string): string => (rest ? `${TASK_ROOT}/${folder}/${rest}` : `${TASK_ROOT}/${folder}`);

/** タスク候補の中のもの（タスク候補のフォルダからの相対）の、ノートのフォルダからの相対パス */
export const candidateNotePath = (rel: string): string => `${TASK_ROOT}/${CANDIDATE_FOLDER}/${rel}`;

/** ノートのフォルダからの相対パスがタスク候補の中なら、タスク候補のフォルダからの相対（タスク候補そのものは ""。外なら null） */
export function candidateRelOf(notePath: string): string | null {
  const root = `${TASK_ROOT}/${CANDIDATE_FOLDER}`;
  if (notePath === root) return "";
  return notePath.startsWith(`${root}/`) ? notePath.slice(root.length + 1) : null;
}

/** タスク候補になるファイルか（.md だけ。「.」で始まる名前は除く） */
export function isCandidateFile(rel: string): boolean {
  const name = baseName(rel);
  return !name.startsWith(".") && name.toLowerCase().endsWith(".md") && name.length > 3;
}

/** タスク候補の名前（ファイル名から .md を除いたもの） */
export function candidateItemName(rel: string): string {
  return baseName(rel).replace(/\.md$/i, "");
}

/** ノートのフォルダからの相対パスが、タスクのフォルダの中のファイルなら、そのフォルダの名前（タスク候補・置き場の外・フォルダそのものなら null） */
export function taskFolderOfNotePath(notePath: string): string | null {
  const parts = notePath.split("/");
  if (parts[0] !== TASK_ROOT || parts.length < 3) return null;
  const folder = parts[1];
  return folder === CANDIDATE_FOLDER || folder.startsWith(".") ? null : folder;
}

/** ノートのフォルダからの相対パスが、タスクの置き場の直下のフォルダそのものなら、その名前（そうでなければ null） */
export function taskFolderItself(notePath: string): string | null {
  const parts = notePath.split("/");
  return parts.length === 2 && parts[0] === TASK_ROOT && parts[1] !== CANDIDATE_FOLDER ? parts[1] : null;
}

/** AI のレビューのファイルの名前（1 回目は「レビュー.md」・2 回目から「レビュー 2.md」。番号は半角の空白のあと） */
export const reviewFileName = (n: number): string => (n <= 1 ? "レビュー.md" : `レビュー ${n}.md`);

/** レビューのファイルの番号（「レビュー.md」は 1。レビューのファイルでなければ null） */
export function reviewFileNumber(name: string): number | null {
  const m = /^レビュー(?: ([1-9]\d*))?\.md$/.exec(name);
  if (!m) return null;
  return m[1] === undefined ? 1 : Number(m[1]);
}

/** 名前の一覧（タスクのフォルダの直下のファイル）のうち、いちばん新しい番号のレビューのファイル（なければ null） */
export function latestReviewFile(names: readonly string[]): string | null {
  let best: { name: string; n: number } | null = null;
  for (const name of names) {
    const n = reviewFileNumber(name);
    if (n !== null && (best === null || n > best.n)) best = { name, n };
  }
  return best?.name ?? null;
}
