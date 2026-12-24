import "./workflows.css";
import { Play } from "lucide-react";
import { useActionButton } from "@/features/chat/ui";
import { useRewindActions } from "@/features/conversation/ui/rewindContext";
import { workflowResumeStates, workflowRuns } from "./selectors";

/**
 * 途中で止まったワークフローを、続きから再開するよう Claude に頼む（終わった分は前の結果を使う）。taskIds のうち、いま再開できるものをまとめて頼む。
 * 頼んだあとは、その作業が終わるまで「再開を頼みました」（再開しないまま終わったら、また押せる）。出し方の決まりは resumeStateOf
 */
export function WorkflowResumeButton({ chatId, taskIds }: { chatId: number; taskIds: readonly string[] }) {
  const actions = useRewindActions();
  const state = workflowResumeStates.useWith(chatId, (stateOf) => stateOf(taskIds));
  // 押してから返るまで押せない（すばやく 2 回押しても 1 回だけ頼む）
  const action = useActionButton();
  if (!actions || state === "hidden") return null;
  if (state === "asked") return <span className="workflow-resume muted">再開を頼みました</span>;
  const resume = () => {
    const stateOf = workflowResumeStates.read(chatId);
    const ready = workflowRuns.read(chatId).filter((run) => taskIds.includes(run.task_id) && stateOf([run.task_id]) === "ready");
    if (ready.length > 0) action.press("resume", () => actions.resumeWorkflows(ready), "再開を頼めませんでした");
  };
  return (
    <button type="button" className="btn workflow-resume" data-size="sm" title="止まったところから続けるよう、Claude に頼みます（終わった分は、前の結果を使います）" disabled={action.pending("resume")} onClick={resume}>
      <Play size={12} aria-hidden />
      再開
    </button>
  );
}
