import "./workflows.css";
import { Workflow } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import { workflowProgressOf } from "@shared/chat/workflows";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { WorkflowAgents } from "./WorkflowAgents";

/** 裏で動いている作業の一覧の、ワークフローの行（名前・終わった数 / 全体の数・いまの段階）。名前を押すと、中のサブエージェントを下に並べる */
export function WorkflowTaskRow({ run, stopButton }: { run: WorkflowRunData; stopButton: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { done, total } = workflowProgressOf(run);
  const progress = [total > 0 && `${done} / ${total} 終了`, run.phase].filter(Boolean).join("・");
  return (
    <li>
      <div className="background-task">
        <Workflow size={13} aria-hidden className="muted" />
        <button type="button" className="link-button hover-bg background-task-name" aria-expanded={open} title={`「${run.name}」のサブエージェントを${open ? "たたむ" : "見る"}`} onClick={() => setOpen(!open)}>
          <Chevron open={open} /> {run.name}
        </button>
        {progress && <span className="workflow-progress">{progress}</span>}
        {stopButton}
      </div>
      {open && <WorkflowAgents run={run} />}
    </li>
  );
}
