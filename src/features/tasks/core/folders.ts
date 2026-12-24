// タスクの置き場（ノートのフォルダの `_tasks/`）を読む: 直下のフォルダと、タスク候補・見出し。DB のタスクと合わせるのは resolveFolders（純粋）
import fs from "node:fs/promises";
import path from "node:path";
import { compareNames, compareTreeItems, joinPath } from "@shared/foundation/path";
import { CANDIDATE_FOLDER, TASK_ROOT, isCandidateFile, parseTaskFolder } from "@shared/tasks/names";
import { CANDIDATE_FOLDER_LABEL, TASK_ROOT_LABEL } from "@shared/tasks/pathNames";
import type { Project } from "@shared/projects/types";
import type { FixedFolder } from "@/features/notes/core/index";

/**
 * 動かさせないフォルダ（名前で探すので、名前を変える・動かす・消すと、中のタスクと候補を見失う）。folderPaths は DB にあるタスクのフォルダ。
 * タスク候補は DB にないものもあり、初めからないのか消えたのかを見分けられないので、あるはずのものは答えない
 */
export const taskFixedFolders = (folderPaths: (project: Project) => string[]): readonly FixedFolder[] => [
  { path: TASK_ROOT, label: TASK_ROOT_LABEL, areas: ["notes"], reason: `「${TASK_ROOT_LABEL}」は Kickoff がタスクを入れるフォルダなので、名前の変更・移動・削除はできません`, expected: folderPaths },
  { path: `${TASK_ROOT}/${CANDIDATE_FOLDER}`, label: CANDIDATE_FOLDER_LABEL, areas: ["notes"], reason: `「${CANDIDATE_FOLDER_LABEL}」は Kickoff がタスク候補を入れるフォルダなので、名前の変更・移動・削除はできません（中の候補は動かせます）` },
];

/** 置き場の直下のフォルダ（タスク候補と「.」で始まるものを除く） */
export interface ScannedFolder {
  name: string;
  /** 名前の頭の番号（番号付きでなければ null） */
  prefix: number | null;
}

export interface TaskRootScan {
  exists: boolean;
  folders: ScannedFolder[];
  /** タスク候補（タスク候補のフォルダからの相対。.md だけ。ノートの一覧と同じく、フォルダを先に名前の順） */
  candidateFiles: string[];
  /** タスク候補の中のフォルダ（見出し。タスク候補のフォルダからの相対） */
  candidateDirs: string[];
}

const readDir = (dir: string) => fs.readdir(dir, { withFileTypes: true }).catch(() => null);

/** 置き場を読む（なければ空。リンクはたどらない） */
export async function scanTaskRoot(root: string): Promise<TaskRootScan> {
  const items = await readDir(root);
  if (!items) return { exists: false, folders: [], candidateFiles: [], candidateDirs: [] };
  const folders: ScannedFolder[] = [];
  for (const item of items) {
    if (!item.isDirectory() || item.name.startsWith(".") || item.name === CANDIDATE_FOLDER) continue;
    folders.push({ name: item.name, prefix: parseTaskFolder(item.name)?.number ?? null });
  }
  folders.sort((a, b) => compareNames(a.name, b.name));
  const candidateFiles: string[] = [];
  const candidateDirs: string[] = [];
  const walk = async (rel: string): Promise<void> => {
    const entries = await readDir(path.join(root, CANDIDATE_FOLDER, rel));
    if (!entries) return;
    // ノートの一覧（sortTreeNodes）と同じ順（フォルダを先に・数は数として）
    const items = entries.filter((e) => !e.name.startsWith(".")).map((e) => ({ name: e.name, dir: e.isDirectory(), file: e.isFile() }));
    for (const e of items.sort(compareTreeItems)) {
      const child = joinPath(rel, e.name);
      if (e.dir) {
        candidateDirs.push(child);
        await walk(child);
      } else if (e.file && isCandidateFile(child)) candidateFiles.push(child);
    }
  };
  await walk("");
  return { exists: true, folders, candidateFiles, candidateDirs };
}

/** フォルダを読めるか（scanTaskRoot が置き場を読めなければ何も出さないのと同じ見方。中は読まない） */
const canOpenDir = (dir: string): Promise<boolean> => fs.opendir(dir).then((d) => d.close().then(() => true, () => true), () => false);

/**
 * タスク候補 rel（タスク候補のフォルダからの相対）がいまあるか。scanTaskRoot の candidateFiles に入るのと同じ条件（置き場を読める・どの名前も「.」で始まらない・
 * 途中はリンクでないフォルダ・最後はリンクでないファイルの .md）を、置き場全体でなくそのパスの途中のフォルダだけ読んで確かめる。
 * 名前は読んだ一覧と文字のまま比べる（lstat は、大文字・小文字や Unicode の正規化だけが違う名前にも当たるので使わない）
 */
export async function candidateExists(root: string, rel: string): Promise<boolean> {
  if (!isCandidateFile(rel) || !(await canOpenDir(root))) return false;
  const names = rel.split("/");
  let dir = path.join(root, CANDIDATE_FOLDER);
  for (const [i, name] of names.entries()) {
    if (name.startsWith(".")) return false;
    const entry = (await readDir(dir))?.find((e) => e.name === name);
    if (!entry || !(i === names.length - 1 ? entry.isFile() : entry.isDirectory())) return false;
    dir = path.join(dir, name);
  }
  return true;
}

/** DB のタスク（合わせるのに要る項目） */
interface KnownTask {
  id: number;
  number: number;
  folder: string;
}

export interface FolderResolution {
  /** タスクの ID → 見つかったフォルダ（見つからなければ null） */
  found: Map<number, string | null>;
  /** 取り込み待ち（DB にない番号付きのフォルダ。duplicate は同じ番号のタスク・ほかの取り込み待ちがある） */
  pending: { folder: string; number: number; duplicate: boolean }[];
}

/**
 * DB のタスクと置き場のフォルダを合わせる。覚えたフォルダの名前がそのままあればそれ、なければ控えの番号、次に名前の頭の番号で見つけ直す
 * （同じ番号のフォルダが 2 つあれば、覚えたフォルダが正で、もう一方は取り込めない取り込み待ち）。backupNumbers は覚えたフォルダでないものの控えの番号
 */
export function resolveFolders(tasks: readonly KnownTask[], folders: readonly ScannedFolder[], backupNumbers: ReadonlyMap<string, number>): FolderResolution {
  const found = new Map<number, string | null>();
  const names = new Set(folders.map((f) => f.name));
  const claimed = new Set<string>();
  for (const t of tasks) {
    if (names.has(t.folder) && !claimed.has(t.folder)) {
      found.set(t.id, t.folder);
      claimed.add(t.folder);
    }
  }
  const free = () => folders.filter((f) => !claimed.has(f.name));
  for (const t of tasks) {
    if (found.has(t.id)) continue;
    const match = free().find((f) => backupNumbers.get(f.name) === t.number) ?? free().find((f) => !backupNumbers.has(f.name) && f.prefix === t.number);
    found.set(t.id, match?.name ?? null);
    if (match) claimed.add(match.name);
  }
  const used = new Set(tasks.map((t) => t.number));
  const pending: FolderResolution["pending"] = [];
  // 番号の順（数として。10000 は 9999 の次）。同じ番号は名前の順で、先のものを取り込める側にする
  const numbered = free().flatMap((f) => {
    const number = backupNumbers.get(f.name) ?? f.prefix;
    return number === null ? [] : [{ folder: f.name, number }];
  });
  numbered.sort((a, b) => a.number - b.number || compareNames(a.folder, b.folder));
  for (const { folder, number } of numbered) {
    pending.push({ folder, number, duplicate: used.has(number) });
    used.add(number);
  }
  return { found, pending };
}

/** 置き場のフォルダ・控えのいちばん大きい番号（なければ 0） */
export function largestNumber(folders: readonly ScannedFolder[], backupNumbers: ReadonlyMap<string, number>): number {
  let max = 0;
  for (const f of folders) max = Math.max(max, f.prefix ?? 0, backupNumbers.get(f.name) ?? 0);
  return max;
}
