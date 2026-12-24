// 送る前の新しいチャット（下書き）がつなぐタスクの片付け（消したタスクの番号のまま送ると、コアに断られるため）
import { useEffect } from "react";
import { onServerEvent } from "@/foundation/ui/api/events";
import type { AppHost } from "@/foundation/ui/shell/points";
import { watchDraftLinks } from "@/features/composer/ui";
import { tasksApi } from "./api";

/** タスクを消したら、そのタスクにつなぐ下書きを、タスクなしに戻す（やめるときは返り値を呼ぶ。決まりは watchDraftLinks） */
export const watchDraftTasks = (): (() => void) =>
  watchDraftLinks({
    idOf: (draft) => draft.task?.number,
    cleared: { task: undefined },
    load: async (projectId) => (await tasksApi("GET /api/tasks")).filter((t) => t.project_id === projectId).map((t) => t.number),
    onDeleted: (leave) =>
      onServerEvent("tasks", (e) => {
        if (e.deleted && e.number !== null) leave(e.project_id, e.number);
      }),
  });

/** アプリの根に置く物（下書きは全ウィンドウで共有なので、メインのウィンドウだけ） */
export const draftTasksHost: AppHost = { id: "tasks.draftTasks", windows: "main", useEffect: () => useEffect(watchDraftTasks, []) };
