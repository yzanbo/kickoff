import "./RelatedWindowPage.css";
import { useEffect, useRef, useState } from "react";
import { useServerEvent } from "@/foundation/ui/api/events";
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";
import { useHasUnsaved } from "@/foundation/ui/document/unsaved";
import { ListDetail } from "@/foundation/ui/kit/layout/ListDetail";
import { useListDetail } from "@/foundation/ui/kit/layout/useListDetail";
import { onCloseRequested } from "@/foundation/ui/lib/desktopApp";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { Panel, usePanel, type PanelFrame } from "@/features/panel/ui";
import { storage } from "@/features/tasks/ui/storage";
import { useTaskDetail } from "@/features/tasks/ui/stores";
import { RelatedSidebar } from "./RelatedSidebar";
import { relatedEnd } from "./relatedModel";
import { relatedScope, startRelatedWindow } from "./relatedWindow";
import type { TaskPlace } from "./taskItem";
import { TaskOpenScope } from "./TaskOpenScope";

/** 欄はウィンドウの右いっぱいなので、閉じる・幅を変えるなどの道具を出さない */
const FIXED_FRAME: PanelFrame = { fixed: true };

/** タスク関連ウィンドウの中身（左にそのタスクのファイル・参考資料・PR・Issue の一覧、右に開いたもののタブ）。頼みを受け始めてから描く */
export function RelatedWindowPage({ route: { projectId, number } }: { route: TaskPlace }) {
  // このウィンドウの ⌘K は、このプロジェクトのものを探す（作業場所はツールパネルのもの）
  useDeclareWindowPlace({ projectId });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const stop = startRelatedWindow({ projectId, number });
    setReady(true);
    return stop;
  }, [projectId, number]);
  useCloseCheck();
  return <div className="popout-body">{ready ? <RelatedPanes projectId={projectId} number={number} /> : <div className="page muted">読み込み中…</div>}</div>;
}

/** ✕（メインプロセスが閉じるのを止めて知らせる）: 全部のタブの書きかけを確かめてから閉じる */
function useCloseCheck(): void {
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

/** タスク（かプロジェクト）が消えたら閉じる。書きかけがあれば、片付くまで閉じずに true（知らせを出す） */
function useGoneEnd(projectId: number, taskGone: boolean): boolean {
  const [projectGone, setProjectGone] = useState(false);
  useServerEvent("project_deleted", (e) => void (e.id === projectId && setProjectGone(true)));
  const end = relatedEnd(taskGone || projectGone, useHasUnsaved(() => true));
  useEffect(() => {
    if (end === "close") closeSelf();
  }, [end]);
  return end === "notice";
}

function RelatedPanes({ projectId, number }: TaskPlace) {
  const panel = usePanel("task", relatedScope({ projectId, number }));
  const { data: detail, error } = useTaskDetail(projectId, number);
  const gone = useGoneEnd(projectId, detail === null);
  // 狭いときに一覧と中身を切り替えない（最小の幅でも両方が入る。一覧を広げすぎた分は CSS の max-width で縮める）
  const layout = useListDetail({ width: storage.settings.relatedListWidth, hidden: storage.settings.relatedListHidden, min: 180, keep: 360, detailMin: 0, hasSelection: panel.tabs.length > 0 });
  return (
    <TaskOpenScope projectId={projectId} number={number} name={detail?.task.name ?? null}>
      {gone && (
        <p className="task-related-gone" role="status">
          このタスクは消されました。保存していない変更を片付けると、このウィンドウは閉じます。
        </p>
      )}
      <ListDetail
        state={layout}
        listClassName="task-related-list"
        listLabel="タスクの資料の一覧を表示"
        list={<RelatedSidebar projectId={projectId} detail={detail} error={error} onHide={layout.hide} />}
        detail={<Panel panel={panel} frame={FIXED_FRAME} />}
      />
    </TaskOpenScope>
  );
}
