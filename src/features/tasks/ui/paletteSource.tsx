// ⌘K の「タスク」の行: 全プロジェクトの番号の付いたタスク（行の計算は ./taskPaletteModel.ts。登録は ./paletteSources.ts）。
// ↵ はツールバーのアイコンと同じ所のツールパネルの「タスク」でその 1 件を開き（ほかのプロジェクトなら本体をそのプロジェクトへ移す）、
// ⌘↵ は「タスク」の画面だけの別ウィンドウでその 1 件を開く（本体のツールパネルは動かさない）
import type { PaletteItem } from "@/features/palette/ui";
import { TaskStateBadge } from "@/features/chat/ui";
import { openViewFromPalette, ProjectMark, useProjects, useToolBarProject, viewWindowOpener } from "@/features/projects/ui";
import { tasksView } from "./projectViews";
import { useTaskIndex } from "./stores";
import { paletteTaskRows } from "./taskPaletteModel";
import { taskRecentRef } from "./taskRecent";

const NONE: readonly PaletteItem[] = [];

/** ⌘K のタスクの行（enabled の間だけ全プロジェクトのタスクを読む） */
export function useTaskItems(enabled: boolean): readonly PaletteItem[] {
  // hook の値は受けてから並べる（hook を関数の引数の中で呼ぶと React Compiler が行を覚えず、描くたびに新しい行を返す）
  const { projectsById } = useProjects();
  const toolBarProject = useToolBarProject();
  const index = useTaskIndex(enabled).data;
  if (!enabled || !index) return NONE;
  const Icon = tasksView.icon;
  return paletteTaskRows(index, (id) => projectsById.has(id), toolBarProject).flatMap((row): PaletteItem[] => {
    const project = projectsById.get(row.projectId);
    if (!project) return [];
    const request = { kind: "task" as const, number: row.number };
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
        run: () => openViewFromPalette(row.projectId, tasksView.id, request),
        openInWindow: viewWindowOpener(project, tasksView.id, { request }),
      },
    ];
  });
}
