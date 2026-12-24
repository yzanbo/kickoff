// 1 件の画面の「ファイル」の木（タスクのフォルダの中身。ノートの一覧から作り、並びはファイルの木と同じ = フォルダが先・名前の順）
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteEntry } from "@shared/notes/types";
import { designFileOf, reviewFilesOf, specFileOf, taskFolderPath } from "@shared/tasks/names";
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

/** ノートの一覧（ノートのフォルダからの相対）のうち、タスクのフォルダ folder の中のものを木にする */
export function taskFileTree(entries: readonly NoteEntry[], folder: string): TaskFileNode[] {
  const prefix = `${taskFolderPath(folder)}/`;
  const files: string[] = [];
  const dirs: string[] = [];
  for (const entry of entries) {
    if (!entry.path.startsWith(prefix)) continue;
    const rel = entry.path.slice(prefix.length);
    // 「.」で始まる名前（控えなど）とその中は、ノートの一覧と同じく見せない
    if (!rel || isHiddenNotePath(rel)) continue;
    (entry.dir ? dirs : files).push(rel);
  }
  return buildTree({ files, ignored: [], empty_dirs: dirs }).map(toNode);
}

/** タスクのフォルダの直下のファイルの名前 */
function topFileNames(entries: readonly NoteEntry[], folder: string): string[] {
  const prefix = `${taskFolderPath(folder)}/`;
  return entries.filter((e) => !e.dir && e.path.startsWith(prefix) && !e.path.slice(prefix.length).includes("/")).map((e) => e.path.slice(prefix.length));
}

/** タスクのフォルダの直下で、その側のいちばん新しい AI のレビューのファイルの名前（レビュー確認の画面の行。なければ null） */
export function taskReviewFile(entries: readonly NoteEntry[], folder: string, side: ReviewSide): string | null {
  return reviewFilesOf(topFileNames(entries, folder), side)[0] ?? null;
}

/** タスクのフォルダの直下にある、その側のレビューのファイル（仕様レビュー N.md か、実装後レビュー N.md と古い レビュー N.md）の名前（番号の大きい順） */
export const taskReviewFiles = (entries: readonly NoteEntry[], folder: string, side: ReviewSide): string[] => reviewFilesOf(topFileNames(entries, folder), side);

/** タスクのフォルダの直下の設計書の名前と、最後に変えた時刻（「設計」の欄。なければ null） */
export function taskDesignEntry(entries: readonly NoteEntry[], folder: string): { name: string; modified_at: string } | null {
  const name = designFileOf(topFileNames(entries, folder));
  const entry = name === null ? undefined : entries.find((e) => e.path === taskFolderPath(folder, name));
  return name === null || entry === undefined ? null : { name, modified_at: entry.modified_at };
}

/** タスクのフォルダの直下の設計書と仕様書の名前（設計確認の画面の行。なければ null） */
export function taskDesignFiles(entries: readonly NoteEntry[], folder: string, taskName: string): { design: string | null; spec: string | null } {
  const names = topFileNames(entries, folder);
  return { design: designFileOf(names), spec: specFileOf(names, taskName) };
}
