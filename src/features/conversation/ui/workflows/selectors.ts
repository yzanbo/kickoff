// ワークフローのセレクター（記録全体から。途中を表示していても、前のワークフローまで分かる）
import type { WorkflowRunData } from "@shared/ai/workflowRun";
import type { ChatEvent } from "@shared/chat/chatEvent";
import { resumeAskedOf, resumeStateOfAll, type WorkflowResumeState } from "@shared/chat/workflows";
import { defineChatSelector, memoLast } from "@/features/chat/ui";

const NO_RUNS: readonly WorkflowRunData[] = [];

/** チャットのワークフローの様子（始まった順。どれも変わっていなければ前の配列のまま） */
export const workflowRuns = defineChatSelector(["log"], () => {
  let prev = NO_RUNS;
  const runs = memoLast((events: ChatEvent[]): readonly WorkflowRunData[] => {
    const next = events.flatMap((e) => (e.type === "workflow" ? [e.data] : []));
    if (next.length !== prev.length || next.some((run, i) => run !== prev[i])) prev = next;
    return prev;
  });
  return (src, chatId) => runs(src.log(chatId).digest);
});

/** ワークフロー（task_id）ごとの、［再開］の出し方 */
export const workflowResumeStates = defineChatSelector(["detail", "log"], () => (src, chatId) => {
  const { chat, live } = src.detail(chatId);
  const runs = workflowRuns.read(chatId);
  return (taskIds: readonly string[]): WorkflowResumeState => {
    if (!chat || !runs.some((run) => taskIds.includes(run.task_id))) return "hidden";
    return resumeStateOfAll(taskIds, { runs, chat, asked: resumeAskedOf(src.log(chatId).digest, live), wait: live.resume_wait });
  };
});
