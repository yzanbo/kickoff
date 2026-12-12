// tasks がプロジェクトの画面の表（projectViews）に出す画面: タスク（ノートのフォルダの「タスク/」。作業場所には関係しない）
import { ClipboardList } from "lucide-react";
import { TASKS_VIEW_NAME } from "@shared/tasks/viewNames";
import type { ProjectViewDef } from "@/features/projects/ui";
import { TasksViewPage } from "./TasksViewPage";

export const tasksView: ProjectViewDef = { id: "tasks", ...TASKS_VIEW_NAME, icon: ClipboardList, group: "tasks", order: 75, common: true, places: ["toolPanel", "chatSide"], Page: TasksViewPage };
