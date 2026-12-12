import type { PaletteNamedSource } from "@/features/palette/ui";
import { useTaskItems } from "./paletteSource";

/** ⌘K の「タスク」のピル（名前の仲間・初めは ON。全プロジェクトの番号の付いたタスクを番号と名前で探す） */
export const taskPaletteSource: PaletteNamedSource = {
  id: "tasks",
  label: "タスク",
  order: 60,
  byDefault: true,
  useItems: useTaskItems,
};
