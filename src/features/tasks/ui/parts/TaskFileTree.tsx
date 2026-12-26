import "./sectionNote.css";
import { useState } from "react";
import { taskFolderPath } from "@shared/tasks/names";
import type { TaskSummary } from "@shared/tasks/types";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { TreeView } from "@/foundation/ui/kit/list/TreeView";
import { useTree } from "@/foundation/ui/kit/list/useTree";
import { pathLabel } from "@/foundation/ui/pathNames";
import { useNoteList } from "@/features/notes/ui";
import { taskFileTree, type TaskFileNode } from "@/features/tasks/ui/fileTreeModel";

/** 木のすべての行（key で引く） */
function indexNodes(nodes: readonly TaskFileNode[], out = new Map<string, TaskFileNode>()): Map<string, TaskFileNode> {
  for (const node of nodes) {
    out.set(node.key, node);
    if (node.children) indexNodes(node.children, out);
  }
  return out;
}

/** タスクのフォルダの中身（見せているとき（enabled）だけ読む。どちらも届くまでは undefined。count はファイルの数） */
export function useTaskFiles(projectId: number, task: TaskSummary, enabled: boolean): { nodes: TaskFileNode[] | undefined; count: number | undefined } {
  const list = useNoteList(projectId, enabled && !task.folder_missing);
  if (!list.data) return { nodes: undefined, count: undefined };
  const nodes = taskFileTree(list.data.entries, task.folder);
  return { nodes, count: [...indexNodes(nodes).values()].filter((n) => !n.dir).length };
}

/** タスクのフォルダの中身の木（ノートの一覧と同じ形。ファイルを押すと onOpen にノートのフォルダからのパスを渡す。開いたフォルダは覚えない） */
export function TaskFileTree({ task, nodes, onOpen }: { task: TaskSummary; nodes: TaskFileNode[] | undefined; onOpen: (path: string) => void }) {
  const byKey = indexNodes(nodes ?? []);
  const [opened, setOpened] = useState<readonly string[]>([]);
  const setOpen = (key: string, next: boolean) => setOpened((keys) => (next ? [...keys.filter((k) => k !== key), key] : keys.filter((k) => k !== key)));
  const tree = useTree<string, TaskFileNode>({
    roots: nodes ?? [],
    open: { isOpen: (key) => opened.includes(key), set: setOpen },
    onActivate: (key) => {
      const node = byKey.get(key);
      if (node?.dir) setOpen(key, !opened.includes(key));
      else if (node) onOpen(taskFolderPath(task.folder, key));
    },
    label: "タスクのフォルダのファイル",
  });
  if (task.folder_missing) return <p className="task-detail-note muted small">フォルダが見つからないので、中身を出せません。</p>;
  if (nodes?.length === 0) return <p className="task-detail-note muted small">フォルダは空です。Finder からノートの一覧のこのフォルダへドラッグするか、AI に頼むと資料を置けます。</p>;
  return (
    <TreeView
      tree={tree}
      renderRow={(row) => (
        <>
          <span className="tree-chevron">{row.hasChildren && <Chevron open={row.open} />}</span>
          <FileIcon name={row.node.name} dir={row.node.dir} open={row.open} />
          <span className="tree-name">{pathLabel(taskFolderPath(task.folder, row.key))}</span>
        </>
      )}
    />
  );
}
