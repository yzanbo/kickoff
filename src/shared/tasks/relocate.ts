// 見つからないノートの場所を探し直す: 番号付きのフォルダ（NNNN_）は同じ番号のタスクのいまのフォルダへ、前の Kickoff の名前（oldNames.ts）はいまの名前へ読み替える
// （古い場所の書き方が、過去のチャット・メモリー・ノートに残っていても開けるように）。コア（AI の open_note）と画面（ノートのリンク・開いたノート）で同じに決め、
// あるかは呼ぶ側が確かめる。一覧・種類の見分けでは使わない（いまの名前だけを見る）
import { splitExtension } from "@shared/foundation/path";
import { CANDIDATE_FOLDER, DESIGN_DIR, DESIGN_FILE, isTaskDoc, parseTaskFolder, REVIEW_DIRS, reviewFilePath, SPEC_DIR, specFilePath, stripTaskMark, TASK_ROOT } from "./names";
import { OLD_CANDIDATE_FOLDER, OLD_DESIGN_DIR, OLD_DESIGN_FILES, OLD_HTML_SPEC_END, OLD_REVIEW_DIRS, OLD_REVIEW_HEADS, OLD_TASK_ROOT, OLD_TASK_ROOTS } from "./oldNames";
import { REVIEW_SIDES } from "./reviews";

/** パスの中の、番号付きのフォルダの位置（なければ -1）。最後の部分は拡張子があればファイルなので見ない（「2026_議事録.md」を 2026 番にしない） */
function numberedFolderAt(parts: readonly string[]): number {
  return parts.findIndex((part, i) => parseTaskFolder(part) !== null && (i < parts.length - 1 || !part.includes(".")));
}

/** パスに番号付きのフォルダがあれば、その番号（探し直す前に、コアが置き場を読み直すかを決める） */
export function numberedFolderOf(path: string): number | null {
  const parts = path.split("/");
  const at = numberedFolderAt(parts);
  return at < 0 ? null : (parseTaskFolder(parts[at])?.number ?? null);
}

/** 頭の印（【仕様済】など）を外した名前（取り込むと印が外れるので、比べるときは外して比べる） */
const bare = (name: string): string => stripTaskMark(name).name;

/**
 * フォルダと同じ名前のファイル（タスクの名前を変えると一緒に変わり、取り込むと頭の印が外れる）を、いまのフォルダの名前に読み替える。
 * 同じ名前のファイルでなければ null
 */
function sameNameFile(file: string, oldName: string, newName: string): string | null {
  const [stem, ext] = splitExtension(file);
  if (stem !== oldName && bare(stem) !== bare(oldName)) return null;
  return newName + ext;
}

/** 決まった名前の場所 fixed と、名前がぶつかって元の名前のままフォルダ dir に入ったときの場所（先に当てる順） */
const fixedOrKept = (fixed: string, dir: string, file: string): string[] => [...new Set([fixed, `${dir}/${file}`])];

/** タスクのフォルダのすぐ下にあった、前の名前のファイルの新しい場所（前の名前でなければ []） */
function movedRootFile(file: string, oldName: string, newName: string): string[] {
  // 「設計」という名前のタスクの「設計.md」は仕様書なので、仕様書を先に見る
  if (/\.md$/i.test(file) && sameNameFile(file, oldName, newName) !== null) return fixedOrKept(specFilePath(newName), SPEC_DIR, file);
  if (file.endsWith(OLD_HTML_SPEC_END)) return [`${SPEC_DIR}/${file}`];
  if (OLD_DESIGN_FILES.includes(file)) return fixedOrKept(DESIGN_FILE, DESIGN_DIR, file);
  const m = /^(.+?)(?: ([1-9]\d*))?\.md$/.exec(file);
  const side = m && REVIEW_SIDES.find((s) => OLD_REVIEW_HEADS[s].includes(m[1]));
  return m && side ? fixedOrKept(reviewFilePath(side, Number(m[2] ?? 1)), REVIEW_DIRS[side], file) : [];
}

/**
 * タスクのフォルダの中の前の名前のパス（rest。タスクのフォルダからの相対）の、いまの名前での場所（先に当てる順。前の名前でなければ []）。
 * 2 つ目は、名前がぶつかって元の名前のまま新しいフォルダに入れたときの場所。oldName・newName は、パスを書いたときといまのタスクの名前（仕様書はタスクの名前と一緒に変わる）
 */
export function movedInTask(rest: string, oldName: string, newName: string): string[] {
  const at = rest.indexOf("/");
  // 濁点を分けた名前（NFD）でも同じ名前として比べる
  const top = (at < 0 ? rest : rest.slice(0, at)).normalize("NFC");
  const side = REVIEW_SIDES.find((s) => top === OLD_REVIEW_DIRS[s]);
  if (at < 0) {
    if (top === OLD_DESIGN_DIR) return [DESIGN_DIR];
    return side ? [REVIEW_DIRS[side]] : movedRootFile(top, oldName.normalize("NFC"), newName);
  }
  const inner = rest.slice(at + 1);
  if (top === OLD_DESIGN_DIR) return inner.normalize("NFC") === OLD_DESIGN_FILES[0] ? fixedOrKept(DESIGN_FILE, DESIGN_DIR, inner) : [`${DESIGN_DIR}/${inner}`];
  if (!side) return [];
  const m = /^(.+) ([1-9]\d*) 回目\.md$/.exec(inner.normalize("NFC"));
  return m && m[1] === OLD_REVIEW_DIRS[side] ? fixedOrKept(reviewFilePath(side, Number(m[2])), REVIEW_DIRS[side], inner) : [`${REVIEW_DIRS[side]}/${inner}`];
}

/** いまのタスクのフォルダが分からないパスの、いまの置き場での場所（前の名前の置き場の中でなければ []） */
function movedInRoot(parts: readonly string[]): string[] {
  if (parts[0] !== OLD_TASK_ROOT) return [];
  const rest = parts[1] === OLD_CANDIDATE_FOLDER ? [CANDIDATE_FOLDER, ...parts.slice(2)] : parts.slice(1);
  return [[TASK_ROOT, ...rest].join("/")];
}

/**
 * 見つからないノートのパス（ノートのフォルダからの相対）の、ありそうないまの場所（先に当てる順。元のパスは入れない。思い当たらなければ []）。
 * folderOf はタスクのいまのフォルダの名前（タスクがなければ null）
 */
export function relocatedTaskPaths(path: string, folderOf: (number: number) => string | null): string[] {
  const parts = path.split("/");
  const top = parts[0].normalize("NFC");
  // タスク候補の中の番号のように見えるフォルダは見出しで、タスクではない。頭が「_」のほかのフォルダ（録音など）も、Kickoff が別の用に決めた置き場
  if ((top === TASK_ROOT && parts[1] === CANDIDATE_FOLDER) || (top !== TASK_ROOT && top.startsWith("_"))) return [];
  const at = numberedFolderAt(parts);
  const old = at < 0 ? null : parseTaskFolder(parts[at]);
  const inCandidates = parts[0] === OLD_TASK_ROOT && parts[1] === OLD_CANDIDATE_FOLDER;
  const folder = old && !inCandidates ? folderOf(old.number) : null;
  if (!old || folder === null) return movedInRoot(parts);
  const newName = parseTaskFolder(folder)?.name ?? folder;
  const rest = parts.slice(at + 1);
  const inPlace = rest.join("/");
  const renamed = rest.length === 2 && rest[0] === SPEC_DIR ? sameNameFile(rest[1], old.name, newName) : null;
  const kept = [...(renamed ? [`${SPEC_DIR}/${renamed}`] : []), inPlace];
  // タスクの置き場だったことのないフォルダの中なら、同じ名前の資料だけを探す（利用者のフォルダの「設計.md」を、タスクの設計書と取り違えない）
  const fromTasks = top === TASK_ROOT || OLD_TASK_ROOTS.includes(top);
  const moved = rest.length === 0 || !fromTasks ? [] : movedInTask(inPlace, old.name, newName);
  // 名前からは仕様書・設計書と分からないまま、種類のフォルダへ入れたもの（「仕様.md」「〇〇 方針.html」など）。ほかの場所にないときだけ当たるように最後に置く
  const byKind = fromTasks && moved.length === 0 && rest.length === 1 && isTaskDoc(inPlace) ? [`${SPEC_DIR}/${inPlace}`, `${DESIGN_DIR}/${inPlace}`] : [];
  // いまの置き場の書き方なら、前の名前と同じ名前の資料（すぐ下の「設計.md」など）を先に当てる
  const order = parts[0] === TASK_ROOT ? [...kept, ...moved] : [...moved, ...kept, ...byKind];
  const base = `${TASK_ROOT}/${folder}`;
  return [...new Set(order.map((rel) => (rel ? `${base}/${rel}` : base)))].filter((c) => c !== path);
}
