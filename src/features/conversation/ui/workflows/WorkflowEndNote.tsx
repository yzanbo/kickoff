import "./workflows.css";
import { Workflow } from "lucide-react";
import type { ChatEventOf } from "@shared/chat/chatEvent";
import { openKey, useTimelineOpen } from "@/features/chat/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { formatFullStamp, formatStamp } from "@/foundation/ui/lib/time";
import { workflowRuns } from "./selectors";
import { WorkflowAgents } from "./WorkflowAgents";
import { WorkflowResumeButton } from "./WorkflowResumeButton";
import { workflowEndText } from "./workflowTexts";

/** ワークフローが終わった（その時刻の位置に 1 行）。「内訳」で中のサブエージェントを並べ、やり残しがあれば続きから再開できる */
export function WorkflowEndNote({ event }: { event: ChatEventOf<"workflow_end"> }) {
  const run = workflowRuns.useWith(event.chat_id, (runs) => runs.find((r) => r.task_id === event.data.task_id));
  // 開閉は流れの見え方の店（仮想スクロールから外れて戻っても開いたまま）
  const [open, setOpen] = useTimelineOpen(event.chat_id, openKey.workflowEnd(event.id));
  if (!run) return null;
  return (
    <div id={`ev-${event.id}`}>
      <div className={cx("event-note workflow-end", run.status === "failed" && "error")}>
        <Workflow size={12} aria-hidden />
        <span>{workflowEndText(run)}</span>
        <span className="event-time" title={formatFullStamp(event.created_at)}>
          {formatStamp(event.created_at)}
        </span>
        {run.agents.length > 0 && (
          <button type="button" className="link-button" aria-expanded={open} title="サブエージェントごとの結果" onClick={() => setOpen(!open)}>
            {open ? "内訳をたたむ" : "内訳"}
          </button>
        )}
        <WorkflowResumeButton chatId={event.chat_id} taskIds={[run.task_id]} />
      </div>
      {open && <WorkflowAgents run={run} />}
    </div>
  );
}
