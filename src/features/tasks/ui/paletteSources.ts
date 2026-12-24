import type { PaletteNamedSource } from "@/features/palette/ui";
import { defineAiToolViewItem } from "@/features/chat/ui";
import { openViewFromPalette } from "@/features/projects/ui";
import { useTaskItems } from "./paletteSource";
import { tasksView } from "./projectViews";
import { taskRequest } from "./taskPaletteModel";
import { taskRecentRef } from "./taskRecent";

/** ⌘K の「タスク」のピル（名前の仲間・初めは ON。全プロジェクトの番号の付いたタスクを番号と名前で探す） */
export const taskPaletteSource: PaletteNamedSource = {
  id: "tasks",
  label: "タスク",
  order: 60,
  byDefault: true,
  useItems: useTaskItems,
};

/** AI の open_tool_view で開くタスク（⌘K の行の ↵ と同じ所で、その 1 件を開く） */
export const taskAiItem = defineAiToolViewItem({
  kind: "task",
  open: (item, at) => openViewFromPalette(at.projectId, tasksView.id, taskRequest(item.number, "ai")),
  recent: (item, at) => taskRecentRef(at.projectId, item.number),
});
