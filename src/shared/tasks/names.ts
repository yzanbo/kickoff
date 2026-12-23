// タスクの置き場の名前の決まり（ノートのフォルダの「タスク/」の中に、タスク候補と「番号_名前」のフォルダ）。コア・画面・AI のツールで同じに読む
import { formatTaskNumber, type TaskState } from "@shared/chat/chatTask";
import { baseName } from "@shared/foundation/path";
import { safeNoteName } from "@shared/notes/names";
import type { ReviewSide } from "./reviews";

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

/** 設計書の名前（タスクのフォルダの直下に置く） */
export const DESIGN_FILE = "設計.md";
/** 前の名前の設計書（探す順。前からあるタスクのファイルの名前は変えないので、読むときはこの名前も探す） */
export const OLD_DESIGN_FILES = ["実装設計.md", "設計書.md", "設計と実装計画.md"] as const;

/**
 * HTML の仕様書の名前か（「名前 仕様書.html」。タスクの名前を変えてもこのファイルの名前は変わらないので、名前の部分は見ない）
 */
export const isHtmlSpecFile = (name: string): boolean => name.endsWith(" 仕様書.html");

/** タスクのフォルダの直下の名前から設計書を選ぶ（いまの名前 → 前の名前の順。なければ null） */
export const designFileOf = (names: readonly string[]): string | null => [DESIGN_FILE, ...OLD_DESIGN_FILES].find((name) => names.includes(name)) ?? null;

/** タスクのフォルダの直下の名前から仕様書を選ぶ（「タスクの名前.md」→ HTML の仕様書（2 つ以上あれば名前の順の 1 つ目）。なければ null） */
export function specFileOf(names: readonly string[], taskName: string): string | null {
  const md = `${taskName}.md`;
  return names.includes(md) ? md : (names.filter(isHtmlSpecFile).sort((a, b) => a.localeCompare(b))[0] ?? null);
}

/** AI のレビューのファイルの名前の頭（側ごと。古い「レビュー N.md」は実装後レビューのファイルとして読む） */
const REVIEW_FILE_HEADS: Record<ReviewSide, string> = { spec: "仕様レビュー", impl: "実装後レビュー" };

/** AI のレビューのファイルの名前（1 回目は「実装後レビュー.md」・2 回目から「実装後レビュー 2.md」。番号は側ごとのレビューの番号で、半角の空白のあと） */
export const reviewFileName = (side: ReviewSide, n: number): string => `${REVIEW_FILE_HEADS[side]}${n <= 1 ? "" : ` ${n}`}.md`;

/** レビューのファイルの側と番号（番号のない名前は 1。古い「レビュー N.md」は実装後レビュー。レビューのファイルでなければ null） */
export function reviewFileOf(name: string): { side: ReviewSide; number: number } | null {
  const m = /^(仕様レビュー|実装後レビュー|レビュー)(?: ([1-9]\d*))?\.md$/.exec(name);
  if (!m) return null;
  return { side: m[1] === "仕様レビュー" ? "spec" : "impl", number: m[2] === undefined ? 1 : Number(m[2]) };
}

/**
 * 名前の一覧（タスクのフォルダの直下のファイル）のうち、その側のレビューのファイルを番号の大きい順に（同じ番号なら新しい名前を先に。
 * 実装後レビューの番号は古い「レビュー N.md」の番号を続けて使うので、同じ番号が並ぶのは古い名前で書き直したときだけ）
 */
export function reviewFilesOf(names: readonly string[], side: ReviewSide): string[] {
  return names
    .map((name) => ({ name, file: reviewFileOf(name) }))
    .filter((x): x is { name: string; file: { side: ReviewSide; number: number } } => x.file !== null && x.file.side === side)
    .sort((a, b) => b.file.number - a.file.number || Number(b.name.startsWith(REVIEW_FILE_HEADS[side])) - Number(a.name.startsWith(REVIEW_FILE_HEADS[side])) || a.name.localeCompare(b.name))
    .map((x) => x.name);
}
