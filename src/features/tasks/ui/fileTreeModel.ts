// 1 件の画面の「ファイル」の木（タスクのフォルダの中身。ノートの一覧から作り、並びは仕様書 → フォルダ → ファイル（名前の順））
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteEntry } from "@shared/notes/types";
import { DESIGN_FILE, designFilesOf, reviewFilesOf, specFileOf, taskFolderPath } from "@shared/tasks/names";
import type { ReviewSide } from "@shared/tasks/reviews";
import { buildTree, type TreeNode } from "@/foundation/ui/kit/list/treeModel";

/** 木の 1 つ（key はタスクのフォルダからの相対パス。フォルダは中がなくても children を持つ） */
export interface TaskFileNode {
  key: string;
  name: string;
  dir: boolean;
  children?: TaskFileNode[];
}

const toNode = (node: TreeNode): TaskFileNode =>
  node.dir ? { key: node.path, name: node.name, dir: true, children: node.children.map(toNode) } : { key: node.path, name: node.name, dir: false };

/** ノートの一覧（ノートのフォルダからの相対）のうち、タスクのフォルダ folder の中のもの（folder からの相対。「.」で始まる名前とその中は、ノートの一覧と同じく除く） */
function entriesIn(entries: readonly NoteEntry[], folder: string): NoteEntry[] {
  const prefix = `${taskFolderPath(folder)}/`;
  return entries.flatMap((entry) => {
    const rel = entry.path.startsWith(prefix) ? entry.path.slice(prefix.length) : "";
    return rel && !isHiddenNotePath(rel) ? [{ ...entry, path: rel }] : [];
  });
}

const filePathsIn = (entries: readonly NoteEntry[], folder: string): string[] => entriesIn(entries, folder).flatMap((e) => (e.dir ? [] : [e.path]));

/** 仕様書の名前（タスクのフォルダの直下だけから選ぶ。なければ null） */
const specOf = (paths: readonly string[], taskName: string): string | null => specFileOf(paths.filter((p) => !p.includes("/")), taskName);

/** タスクのフォルダの中身の木（仕様書は、レビューや設計のフォルダに埋もれないよう先頭に出す） */
export function taskFileTree(entries: readonly NoteEntry[], folder: string, taskName: string): TaskFileNode[] {
  const inside = entriesIn(entries, folder);
  const files = inside.filter((e) => !e.dir).map((e) => e.path);
  const nodes = buildTree({ files, ignored: [], empty_dirs: inside.filter((e) => e.dir).map((e) => e.path) }).map(toNode);
  const spec = specOf(files, taskName);
  return [...nodes.filter((n) => n.key === spec), ...nodes.filter((n) => n.key !== spec)];
}

/** その側のレビューのファイル（タスクのフォルダからの相対。並びは reviewFilesOf） */
export const taskReviewFiles = (entries: readonly NoteEntry[], folder: string, side: ReviewSide): string[] => reviewFilesOf(filePathsIn(entries, folder), side);

/** その側のいちばん新しいレビューの文書（タスクのフォルダからの相対。添えた画像などは除く。なければ null） */
export const taskReviewFile = (entries: readonly NoteEntry[], folder: string, side: ReviewSide): string | null =>
  taskReviewFiles(entries, folder, side).find((path) => path.toLowerCase().endsWith(".md")) ?? null;

/** ファイルと、最後に変えた時刻（path はタスクのフォルダからの相対） */
export interface TaskFileEntry {
  path: string;
  modified_at: string;
}

/** 名前を選ぶ関数 pick に当てはまるファイルを、最後に変えた時刻と一緒に返す（並びは pick のまま） */
function pickEntries(entries: readonly NoteEntry[], folder: string, pick: (paths: string[]) => string[]): TaskFileEntry[] {
  const times = new Map(entriesIn(entries, folder).flatMap((e) => (e.dir ? [] : [[e.path, e.modified_at] as const])));
  return pick([...times.keys()]).map((path) => ({ path, modified_at: times.get(path) ?? "" }));
}

/** 設計のファイル（並びは designFilesOf） */
export const taskDesignEntries = (entries: readonly NoteEntry[], folder: string): TaskFileEntry[] => pickEntries(entries, folder, designFilesOf);

/** 仕様書（なければ null） */
export const taskSpecEntry = (entries: readonly NoteEntry[], folder: string, taskName: string): TaskFileEntry | null =>
  pickEntries(entries, folder, (paths) => {
    const spec = specOf(paths, taskName);
    return spec === null ? [] : [spec];
  })[0] ?? null;

/** 設計書と仕様書（タスクのフォルダからの相対。設計確認の画面の行。なければ null） */
export function taskDesignFiles(entries: readonly NoteEntry[], folder: string, taskName: string): { design: string | null; spec: string | null } {
  const paths = filePathsIn(entries, folder);
  return { design: paths.includes(DESIGN_FILE) ? DESIGN_FILE : null, spec: specOf(paths, taskName) };
}
