// プロジェクトの画面の見出し（projectHeaderItems）に出す、タスクの一覧のボタン
import type { ProjectHeaderItem } from "@/features/projects/ui";
import { HeaderTasksButton } from "./HeaderTasksButton";

export const headerTasksItem: ProjectHeaderItem = { id: "headerTasks", slot: "afterViews", order: 10, Component: HeaderTasksButton };
