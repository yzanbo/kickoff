// タスクの一覧の行を運ぶドラッグ（1 件の画面の参考資料の欄と、一覧の状態の小見出しが受ける。仕組みは kit/drag）
import type { DragEvent } from "react";
import { dragKind, jsonCodec, useDragEnd } from "@/foundation/ui/kit/drag/dragKind";
import { startDragGhost } from "@/foundation/ui/kit/dragGhost";
import { createCell, useCell } from "@/foundation/ui/store";
import { taskDragOf, type TaskDragData } from "./refDropModel";

export const TASK_DRAG = dragKind<TaskDragData>("application/x-kickoff-task", jsonCodec(taskDragOf));

/** いま運んでいるタスク（ドラッグの間だけ出す空の状態の見出しに使う。ツールパネルと右の欄の一覧がどちらも読む。運んでいなければ null） */
const dragging = createCell<TaskDragData | null>(null);

/**
 * タスクの行のドラッグを始める。運んでいる印は startDragGhost の after で入れる（dragstart の中で見出しを足して描き直すと、ドラッグが取り消される）。
 * after が来る前に落とした・やめた（TASK_DRAG の覚えが消えた）ときは入れない
 */
export function startTaskDrag(e: DragEvent, value: TaskDragData) {
  TASK_DRAG.start(e, value);
  startDragGhost(e, { after: () => TASK_DRAG.current() !== undefined && dragging.set(value) });
}

/**
 * いま運んでいるタスク。消すのは落とし先の処理のあと（すぐ消すと、ドラッグの間だけ出す見出しが drop を受ける前に消えて、落としても何も起きない。kit の useDragging と同じ）
 */
export function useDraggingTask(): TaskDragData | null {
  const value = useCell(dragging);
  useDragEnd(() => setTimeout(() => dragging.set(null)), value !== null);
  return value;
}
