import { useEffect } from "react";
import { useCloseCheck } from "@/foundation/ui/document/useCloseCheck";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { Panel, usePanel, type PanelFrame } from "@/features/panel/ui";
import { useTaskDetail } from "@/features/tasks/ui/stores";
import { RelatedGone } from "./RelatedGone";
import type { TabWindowPlace } from "./relatedRequests";
import { startRelatedTabWindow, tabWindowScope } from "./tabWindow";
import { TaskOpenScope } from "./TaskOpenScope";

const SINGLE_FRAME: PanelFrame = { fixed: true, single: true };

/** タスク関連ウィンドウから外に出したタブ 1 つの中身。中で押したものは、タスクの画面と同じくタスク関連ウィンドウで開く */
export function RelatedTabWindowPage({ route: { projectId, number, id } }: { route: TabWindowPlace }) {
  useDeclareWindowPlace({ projectId });
  useEffect(() => startRelatedTabWindow({ projectId, number, id }), [projectId, number, id]);
  useCloseCheck(() => true);
  const panel = usePanel("task", tabWindowScope({ projectId, number, id }));
  const { data: detail } = useTaskDetail(projectId, number);
  return (
    <div className="popout-body">
      <TaskOpenScope projectId={projectId} number={number} name={detail?.task.name ?? null}>
        <RelatedGone projectId={projectId} taskGone={detail === null} />
        {/* タブは、開いたあとに元のウィンドウから届く */}
        {panel.tabs.length > 0 ? <Panel panel={panel} frame={SINGLE_FRAME} /> : <div className="page muted">読み込み中…</div>}
      </TaskOpenScope>
    </div>
  );
}
