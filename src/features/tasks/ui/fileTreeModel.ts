// 1 件の画面の「ファイル」の木（タスクのフォルダの中身。ノートの一覧から作り、並びは仕様書のフォルダ → ほかのフォルダ → ファイル（名前の順））
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteEntry } from "@shared/notes/types";
import { designFileOf, designFilesOf, reviewFilesOf, reviewRoundOf, nameInDir, SPEC_DIR, specFileOf, taskFolderPath, type TaskFileTime } from "@shared/tasks/names";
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

/** タスクのフォルダの中身の木（仕様書のフォルダは、レビューや設計のフォルダに埋もれないよう先頭に出す） */
export function taskFileTree(entries: readonly NoteEntry[], folder: string): TaskFileNode[] {
  const inside = entriesIn(entries, folder);
  const nodes = buildTree({ files: inside.filter((e) => !e.dir).map((e) => e.path), ignored: [], empty_dirs: inside.filter((e) => e.dir).map((e) => e.path) }).map(toNode);
  return [...nodes.filter((n) => n.key === SPEC_DIR), ...nodes.filter((n) => n.key !== SPEC_DIR)];
}

/** その側のレビューのファイル（タスクのフォルダからの相対。並びは reviewFilesOf） */
export const taskReviewFiles = (entries: readonly NoteEntry[], folder: string, side: ReviewSide): string[] => reviewFilesOf(filePathsIn(entries, folder), side);

/** その側のいちばん新しいレビューの文書（タスクのフォルダからの相対。回の番号のないファイルは除く。なければ null） */
export const taskReviewFile = (entries: readonly NoteEntry[], folder: string, side: ReviewSide): string | null =>
  taskReviewFiles(entries, folder, side).find((path) => reviewRoundOf(nameInDir(path), side) !== null) ?? null;

/** タスクのフォルダの中のファイルと、最後に変えた時刻 */
const fileTimesIn = (entries: readonly NoteEntry[], folder: string): TaskFileTime[] =>
  entriesIn(entries, folder).flatMap((e) => (e.dir ? [] : [{ path: e.path, modified_at: e.modified_at }]));

/** 設計のファイル（並びは designFilesOf） */
export function taskDesignEntries(entries: readonly NoteEntry[], folder: string): TaskFileTime[] {
  const files = new Map(fileTimesIn(entries, folder).map((f) => [f.path, f]));
  return designFilesOf([...files.keys()]).flatMap((path) => files.get(path) ?? []);
}

/** 仕様書（なければ null） */
export const taskSpecEntry = (entries: readonly NoteEntry[], folder: string, taskName: string): TaskFileTime | null => specFileOf(fileTimesIn(entries, folder), taskName);

/** 設計書と仕様書（タスクのフォルダからの相対。設計確認の画面の行。なければ null） */
export function taskDesignFiles(entries: readonly NoteEntry[], folder: string, taskName: string): { design: string | null; spec: string | null } {
  const files = fileTimesIn(entries, folder);
  return { design: designFileOf(files)?.path ?? null, spec: specFileOf(files, taskName)?.path ?? null };
}
