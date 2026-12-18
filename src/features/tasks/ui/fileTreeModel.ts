// 1 件の画面の「ファイル」の木（タスクのフォルダの中身。ノートの一覧から作り、並びはファイルの木と同じ = フォルダが先・名前の順）
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteEntry } from "@shared/notes/types";
import { latestReviewFile, reviewFileNumber, taskFolderPath } from "@shared/tasks/names";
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

/** タスクのフォルダの直下で、いちばん新しい AI のレビューのファイルの名前（実装後レビュー確認の画面の行。なければ null） */
export function taskReviewFile(entries: readonly NoteEntry[], folder: string): string | null {
  const prefix = `${taskFolderPath(folder)}/`;
  const names = entries.filter((e) => !e.dir && e.path.startsWith(prefix) && !e.path.slice(prefix.length).includes("/")).map((e) => e.path.slice(prefix.length));
  return latestReviewFile(names);
}

/** タスクのフォルダの直下にあるレビュー資料（レビュー.md・レビュー 2.md…）のファイル名（番号の大きい順） */
export function taskReviewFiles(entries: readonly NoteEntry[], folder: string): string[] {
  const prefix = `${taskFolderPath(folder)}/`;
  return entries
    .filter((e) => !e.dir && e.path.startsWith(prefix) && !e.path.slice(prefix.length).includes("/"))
    .map((e) => {
      const name = e.path.slice(prefix.length);
      return { name, num: reviewFileNumber(name) };
    })
    .filter((x): x is { name: string; num: number } => x.num !== null)
    .sort((a, b) => b.num - a.num || a.name.localeCompare(b.name))
    .map((x) => x.name);
}
