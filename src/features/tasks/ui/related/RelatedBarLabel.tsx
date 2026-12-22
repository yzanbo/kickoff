import { useEffect } from "react";
import { setPopoutTitle } from "@/foundation/ui/lib/desktopApp";
import { useTaskDetail } from "@/features/tasks/ui/stores";
import { relatedTitle } from "./relatedModel";
import type { TaskPlace } from "./taskItem";

/** ウィンドウの中の見出し（タスクの番号と名前）。名前が分かった・変わったら、macOS の見出しも同じ文にそろえる */
export function RelatedBarLabel({ route: { projectId, number } }: { route: TaskPlace }) {
  const title = relatedTitle(number, useTaskDetail(projectId, number).data?.task.name ?? null);
  useEffect(() => setPopoutTitle(title), [title]);
  return title;
}
