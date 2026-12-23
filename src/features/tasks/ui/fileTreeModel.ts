// 1 件の画面の「ファイル」の木（タスクのフォルダの中身。ノートの一覧から作り、並びはファイルの木と同じ = フォルダが先・名前の順）
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteEntry } from "@shared/notes/types";
import { designFileOf, reviewFilesOf, specFileOf, taskFolderPath } from "@shared/tasks/names";
import { REVIEW_SIDES, type ReviewSide } from "@shared/tasks/reviews";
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

/** タスクのフォルダの直下にあるレビューのファイル（仕様レビュー N.md・実装後レビュー N.md と古い レビュー N.md）の名前（側ごとに番号の大きい順。仕様レビューが先） */
export function taskReviewFiles(entries: readonly NoteEntry[], folder: string): string[] {
  const names = topFileNames(entries, folder);
  return REVIEW_SIDES.flatMap((side) => reviewFilesOf(names, side));
}

/** タスクのフォルダの直下の設計書と仕様書の名前（設計確認の画面の行。なければ null） */
export function taskDesignFiles(entries: readonly NoteEntry[], folder: string, taskName: string): { design: string | null; spec: string | null } {
  const names = topFileNames(entries, folder);
  return { design: designFileOf(names), spec: specFileOf(names, taskName) };
}
