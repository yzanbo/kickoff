import { useState } from "react";
import { Files } from "lucide-react";
import { taskFolderPath } from "@shared/tasks/names";
import type { TaskSummary } from "@shared/tasks/types";
import { FileIcon } from "@/foundation/ui/code/FileIcon";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { TreeView } from "@/foundation/ui/kit/list/TreeView";
import { useTree } from "@/foundation/ui/kit/list/useTree";
import { useNoteList } from "@/features/notes/ui";
import { taskFileTree, type TaskFileNode } from "@/features/tasks/ui/fileTreeModel";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";

/** 木のすべての行（key で引く） */
function indexNodes(nodes: readonly TaskFileNode[], out = new Map<string, TaskFileNode>()): Map<string, TaskFileNode> {
  for (const node of nodes) {
    out.set(node.key, node);
    if (node.children) indexNodes(node.children, out);
  }
  return out;
}

/** 「ファイル」の欄（タスクのフォルダの中身。ノートの一覧と同じ形の木で、ファイルを押すとノートとして開く。開いたフォルダは覚えない） */
export function TaskFiles({ nav, task }: { nav: TaskNav; task: TaskSummary }) {
  const fold = useFold("tasks", "detail:files");
  const list = useNoteList(nav.projectId, fold.open && !task.folder_missing);
  const nodes = list.data ? taskFileTree(list.data.entries, task.folder) : [];
  const byKey = indexNodes(nodes);
  const [opened, setOpened] = useState<readonly string[]>([]);
  const setOpen = (key: string, next: boolean) => setOpened((keys) => (next ? [...keys.filter((k) => k !== key), key] : keys.filter((k) => k !== key)));
  const tree = useTree<string, TaskFileNode>({
    roots: nodes,
    open: { isOpen: (key) => opened.includes(key), set: setOpen },
    onActivate: (key) => {
      const node = byKey.get(key);
      if (node?.dir) setOpen(key, !opened.includes(key));
      else if (node) openNoteFrom(nav, taskFolderPath(task.folder, key));
    },
    label: "タスクのフォルダのファイル",
  });
  const count = [...byKey.values()].filter((n) => !n.dir).length;
  return (
    <FoldSection look={FOLD_ROW} icon={Files} label="ファイル" count={list.data ? count : undefined} open={fold.open} onToggle={fold.toggle}>
      {task.folder_missing ? (
        <p className="task-detail-note muted small">フォルダが見つからないので、中身を出せません。</p>
      ) : list.data && nodes.length === 0 ? (
        <p className="task-detail-note muted small">フォルダは空です。Finder からノートの一覧のこのフォルダへドラッグするか、AI に頼むと資料を置けます。</p>
      ) : (
        <TreeView
          tree={tree}
          renderRow={(row) => (
            <>
              <span className="tree-chevron">{row.hasChildren && <Chevron open={row.open} />}</span>
              <FileIcon name={row.node.name} dir={row.node.dir} open={row.open} />
              <span className="tree-name">{row.node.name}</span>
            </>
          )}
        />
      )}
    </FoldSection>
  );
}
