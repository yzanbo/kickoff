// 1 件の画面の「ファイル」の木（タスクのフォルダの中身。ノートの一覧から作り、並びはファイルの木と同じ = フォルダが先・名前の順）
import type { NoteEntry } from "@shared/notes/types";
import { taskFolderPath } from "@shared/tasks/names";
import { buildTree, type TreeNode } from "@/foundation/ui/kit/list/treeModel";

/** 木の 1 つ（key はタスクのフォルダからの相対パス。フォルダは中がなくても children を持つ） */
export interface TaskFileNode {
  key: string;
  name: string;
  dir: boolean;
  children?: TaskFileNode[];
}

/** 「.」で始まる名前（控えなど）か、その中のもの（ノートの一覧と同じく見せない） */
const isHidden = (rel: string): boolean => rel.split("/").some((part) => part.startsWith("."));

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
    if (!rel || isHidden(rel)) continue;
    (entry.dir ? dirs : files).push(rel);
  }
  return buildTree({ files, ignored: [], empty_dirs: dirs }).map(toNode);
}
