// タスクの置き場の名前の決まり（ノートのフォルダの `_tasks/` の中に、タスク候補と「番号_名前」のフォルダ）。コア・画面・AI のツールで同じに読む。
// 名前は英語で、画面では日本語に読み替える（pathNames.ts）。頭の「_」は Kickoff が決めた名前の印
import { formatTaskNumber, type TaskState } from "@shared/chat/chatTask";
import { baseName } from "@shared/foundation/path";
import { safeNoteName } from "@shared/notes/names";
import type { ReviewSide } from "./reviews";

/** ノートのフォルダの中のタスクの置き場 */
export const TASK_ROOT = "_tasks";
/** タスクの置き場の中のタスク候補（候補の .md を置く。中のフォルダは見出し） */
export const CANDIDATE_FOLDER = "_candidates";
/** 新しく作るタスク候補の仮の名前（作ったらすぐ一覧の行で名前を書いてもらう。タスク化するとタスクの名前になるので、ノートと違って日付は付けない） */
export const UNTITLED_CANDIDATE = "無題のタスク候補";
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

/** タスク・タスク候補・候補のフォルダの名前に使える形（ファイル名に使えない文字を置き換える。空・空白と「.」だけなら null。safeNoteName は「..」を「無題のノート」にするので、別のものを指してしまう） */
export function safeTaskName(name: string): string | null {
  return /^[\s.]*$/.test(name) ? null : safeNoteName(name);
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

// 中のファイルの種類は、名前ではなくすぐ上のフォルダで見分ける（フォルダの外は利用者の資料）

/** 仕様書を置くフォルダ（タスクのフォルダからの相対） */
export const SPEC_DIR = "_spec";
/** 仕様書（タスクのフォルダからの相対。タスクの名前を変えると一緒に変わる） */
export const specFilePath = (taskName: string): string => `${SPEC_DIR}/${taskName}.md`;
/** 設計のファイルを置くフォルダ（タスクのフォルダからの相対。設計書と、設計の図やメモ） */
export const DESIGN_DIR = "_design";
/** 設計書（タスクのフォルダからの相対） */
export const DESIGN_FILE = `${DESIGN_DIR}/design.md`;
/** AI のレビューのファイルを置くフォルダ（側ごと。タスクのフォルダからの相対） */
export const REVIEW_DIRS: Record<ReviewSide, string> = { spec: "_spec-reviews", impl: "_impl-reviews" };
/** レビューのファイルの名前の頭（Finder の検索・ほかのエディタのタブではファイルの名前だけが出るので、名前にも側を入れる） */
const REVIEW_FILE_HEADS: Record<ReviewSide, string> = { spec: "spec-review", impl: "impl-review" };

/**
 * 同じ名前か。Finder や macOS の API で作ったフォルダは濁点を分けた形（NFD）になり、AI が NFC の名前で書いたファイルもその中に入るので、NFC にそろえて比べる。
 * 開くときに使うので、返すパスはディスクの名前のままにする
 */
const sameName = (a: string, b: string): boolean => a.normalize("NFC") === b.normalize("NFC");

/** 仕様書・設計・レビューとして開く文書か（貼った画像などは、同じフォルダにあっても文書とみなさない） */
export const isTaskDoc = (name: string): boolean => /\.(md|html)$/i.test(name) && !name.startsWith(".");

/** タスクのフォルダの中のファイルと、最後に変えた時刻（path はタスクのフォルダからの相対。時刻は ISO 8601 の UTC なので、文字の順で比べられる） */
export interface TaskFileTime {
  path: string;
  modified_at: string;
}

/** フォルダ dir のすぐ下の文書から 1 つ選ぶ（決まった名前 → 新しい順。時刻が同じなら、読むたびに変わらないよう名前の順。なければ null） */
function pickDoc<T extends TaskFileTime>(files: readonly T[], dir: string, fixedName: string): T | null {
  const docs = inDir(files.map((f) => f.path), dir)
    .filter(({ name }) => !name.includes("/") && isTaskDoc(name))
    .flatMap(({ path, name }) => files.filter((f) => f.path === path).map((file) => ({ file, name })));
  const newest = [...docs].sort((a, b) => b.file.modified_at.localeCompare(a.file.modified_at) || a.name.localeCompare(b.name));
  return (docs.find(({ name }) => sameName(name, fixedName)) ?? newest[0])?.file ?? null;
}

/** 仕様書（`_spec/` のすぐ下の文書。「タスクの名前.md」があればそれ） */
export const specFileOf = <T extends TaskFileTime>(files: readonly T[], taskName: string): T | null => pickDoc(files, SPEC_DIR, `${taskName}.md`);
/** 設計書（`_design/` のすぐ下の文書。design.md があればそれ） */
export const designFileOf = <T extends TaskFileTime>(files: readonly T[]): T | null => pickDoc(files, DESIGN_DIR, nameInDir(DESIGN_FILE));

/** いちばん上のフォルダを除いた名前（「_design/図/a.png」→「図/a.png」） */
export const nameInDir = (path: string): string => path.slice(path.indexOf("/") + 1);

/** パスの一覧のうち、フォルダ dir の中のもの（path はそのまま、name は dir からの相対。中のフォルダのものも） */
const inDir = (paths: readonly string[], dir: string): { path: string; name: string }[] =>
  paths.flatMap((path) => {
    const at = path.indexOf("/");
    return at > 0 && sameName(path.slice(0, at), dir) ? [{ path, name: nameInDir(path) }] : [];
  });

/** 設計のファイル（paths も返り値も、タスクのフォルダからの相対。設計書を先頭に、残りは名前の順） */
export function designFilesOf(paths: readonly string[]): string[] {
  const files = inDir(paths, DESIGN_DIR).map(({ path }) => path);
  return files.sort((a, b) => Number(b === DESIGN_FILE) - Number(a === DESIGN_FILE) || a.localeCompare(b));
}

/** AI のレビューのファイル（タスクのフォルダからの相対。n は側ごとのレビューの回の番号） */
export const reviewFilePath = (side: ReviewSide, n: number): string => `${REVIEW_DIRS[side]}/${REVIEW_FILE_HEADS[side]}-${n}.md`;

/** レビューのフォルダの中の名前から、レビューの回の番号（「spec-review-2.md」の形でなければ null。HTML で書いたレビューも同じ） */
export function reviewRoundOf(name: string, side: ReviewSide): number | null {
  const m = /^(.+)-([1-9]\d*)\.(?:md|html)$/.exec(name);
  return m !== null && m[1] === REVIEW_FILE_HEADS[side] ? Number(m[2]) : null;
}

/** その側のレビューのファイル（paths も返り値も、タスクのフォルダからの相対。回の番号の大きい順。番号のないもの（添えた画像など）はその後ろに名前の順） */
export function reviewFilesOf(paths: readonly string[], side: ReviewSide): string[] {
  return inDir(paths, REVIEW_DIRS[side])
    .map(({ path, name }) => ({ path, name, round: reviewRoundOf(name, side) ?? 0 }))
    .sort((a, b) => b.round - a.round || a.name.localeCompare(b.name))
    .map(({ path }) => path);
}

/** AI のレビューのファイルを置くフォルダの名前か */
export const isReviewDir = (name: string): boolean => Object.values(REVIEW_DIRS).includes(name);

/** どこかの番号付きのタスクのフォルダの、すぐ下のフォルダ（isDir に当てはまるもの）の中か（path はノートのフォルダか、それを含む作業場所からの相対） */
function isInTaskDir(path: string, isDir: (name: string) => boolean): boolean {
  const parts = path.split("/");
  return parts.some((part, i) => part === TASK_ROOT && i + 3 < parts.length && parseTaskFolder(parts[i + 1] ?? "") !== null && isDir(parts[i + 2] ?? ""));
}

/** どこかのタスクのレビューのフォルダの中か */
export const isTaskReviewPath = (path: string): boolean => isInTaskDir(path, isReviewDir);

/** どこかのタスクの、種類を決めるフォルダ（仕様書・設計・レビュー）の中か（外へ動かすと、その種類のファイルではなくなる） */
export const isTaskKindPath = (path: string): boolean => isInTaskDir(path, (name) => name === SPEC_DIR || name === DESIGN_DIR || isReviewDir(name));
