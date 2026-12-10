// タスクの一覧の行を運ぶドラッグ（1 件の画面の参考資料の欄が受ける。仕組みは kit/drag）
import { dragKind, jsonCodec } from "@/foundation/ui/kit/drag/dragKind";
import { taskDragOf, type TaskDragData } from "./refDropModel";

export const TASK_DRAG = dragKind<TaskDragData>("application/x-kickoff-task", jsonCodec(taskDragOf));
