import type { TaskSummary } from "@shared/tasks/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "@/features/tasks/ui/storage";
import { useHeldFold, type HeldFold } from "./draftHold";
import { useKeptDefault } from "./useKeptDefault";
import { sectionOpenOf, withSectionOpen, type DetailSection } from "./sectionFoldModel";

/** 1 件の画面の欄 1 つの開閉（タスクごとに覚える。覚え方は sectionFoldModel.ts・書きかけがある間は draftHold.tsx） */
export function useSectionFold(projectId: number, task: Pick<TaskSummary, "number" | "state_changed_at">, section: DetailSection, defaultOpen: boolean): HeldFold {
  const [folds, setFolds] = useSetting(storage.settings.sectionFolds(`${projectId}:${task.number}`));
  const initial = useKeptDefault(task.state_changed_at, defaultOpen);
  return useHeldFold({
    open: sectionOpenOf(folds, task.state_changed_at, section, initial),
    set: (open) => setFolds(withSectionOpen(folds, task.state_changed_at, section, open)),
  });
}
