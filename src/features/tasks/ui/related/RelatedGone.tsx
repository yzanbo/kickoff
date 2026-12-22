import "./RelatedGone.css";
import { useEffect, useRef, useState } from "react";
import { useServerEvent } from "@/foundation/ui/api/events";
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";
import { useHasUnsaved } from "@/foundation/ui/document/unsaved";
import { onCloseRequested } from "@/foundation/ui/lib/desktopApp";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { relatedEnd } from "./relatedModel";

/** ✕（メインプロセスが閉じるのを止めて知らせる）: 全部のタブの書きかけを確かめてから閉じる */
export function useCloseCheck(): void {
  const askingRef = useRef(false);
  useEffect(
    () =>
      onCloseRequested(() => {
        // 聞いている間にもう 1 度押しても、同じことを重ねて聞かない
        if (askingRef.current) return;
        askingRef.current = true;
        void confirmLeave(() => true, { action: "このウィンドウを閉じます。" })
          .then((ok) => ok && closeSelf())
          .finally(() => (askingRef.current = false));
      }),
    [],
  );
}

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
      このタスクは消されました。保存していない変更を片付けると、このウィンドウは閉じます。
    </p>
  );
}
