import "./RelatedGone.css";
import { useEffect, useState } from "react";
import { useServerEvent } from "@/foundation/ui/api/events";
import { useHasUnsaved } from "@/foundation/ui/document/unsaved";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { relatedEnd } from "./relatedModel";

/** タスク（かプロジェクト）が消えたら、このウィンドウを閉じる。書きかけがあれば、片付くまで閉じずに知らせを出す */
export function RelatedGone({ projectId, taskGone }: { projectId: number; taskGone: boolean }) {
  const [projectGone, setProjectGone] = useState(false);
  useServerEvent("project_deleted", (e) => void (e.id === projectId && setProjectGone(true)));
  const end = relatedEnd(taskGone || projectGone, useHasUnsaved(() => true));
  useEffect(() => {
    if (end === "close") closeSelf();
  }, [end]);
  if (end !== "notice") return null;
  return (
    <p className="task-related-gone" role="status">
      {projectGone ? "このプロジェクトは削除されました。" : "このタスクは消されました。"}保存していない変更を片付けると、このウィンドウは閉じます。
    </p>
  );
}
