// ⌘K の「タスク」の行: 全プロジェクトの番号の付いたタスク（行の計算は ./taskPaletteModel.ts。登録は ./paletteSources.ts）。
// ↵ はツールバーのアイコンと同じ所のツールパネルの「タスク」でその 1 件を開き（ほかのプロジェクトなら本体をそのプロジェクトへ移す）、
// ⌘↵ は「タスク」の画面だけの別ウィンドウでその 1 件を開く（本体のツールパネルは動かさない）
import { EMPTY_ROWS, type PaletteItem, type PaletteRows } from "@/features/palette/ui";
import { TaskStateBadge } from "@/features/chat/ui";
import { ProjectMark, useProjects, useWindowProjectId, viewRowOpeners } from "@/features/projects/ui";
import { tasksView } from "./projectViews";
import { useTaskIndex } from "./stores";
import { paletteTaskRows, taskRequest } from "./taskPaletteModel";
import { taskRecentRef } from "./taskRecent";

/** ⌘K のタスクの行（enabled の間だけ全プロジェクトのタスクを読む） */
export function useTaskItems(enabled: boolean): PaletteRows {
  // hook の値は受けてから並べる（hook を関数の引数の中で呼ぶと React Compiler が行を覚えず、描くたびに新しい行を返す）
  const { projectsById } = useProjects();
  const windowProjectId = useWindowProjectId();
  const index = useTaskIndex(enabled).data;
  if (!enabled || !index) return EMPTY_ROWS;
  const Icon = tasksView.icon;
  const items = paletteTaskRows(index, (id) => projectsById.has(id), windowProjectId).flatMap((row): PaletteItem[] => {
    const project = projectsById.get(row.projectId);
    if (!project) return [];
    return [
      {
        key: row.key,
        label: row.label,
        text: row.text,
        aliases: row.aliases,
        hint: project.name,
        hintMark: <ProjectMark project={project} />,
        chips: <TaskStateBadge state={row.state} />,
        icon: <Icon size={15} />,
        recent: taskRecentRef(row.projectId, row.number),
        exactFirst: row.exactFirst,
        ...viewRowOpeners(project, tasksView.id, taskRequest(row.number, "user")),
      },
    ];
  });
  return { items };
}
