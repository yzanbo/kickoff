import type { SideCounts } from "@shared/tasks/findingHome";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskDetail } from "@shared/tasks/types";
import { useNoteList } from "@/features/notes/ui";
import { workFlowOf, type WorkFlowView } from "./workFlowModel";

/** 作業の欄の中身と見出し（ノートの一覧をここで一度だけ読む） */
export function useWorkFlow(projectId: number, detail: TaskDetail, counts: Record<ReviewSide, SideCounts>): WorkFlowView {
  const missing = detail.task.folder_missing;
  const list = useNoteList(projectId, !missing);
  return workFlowOf(detail, counts, missing ? [] : (list.data?.entries ?? null));
}
