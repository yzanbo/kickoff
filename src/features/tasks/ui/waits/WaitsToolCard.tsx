// チャットのツールの行の下に出す、AI が付けた完了待ちの 1 行（contributes.ts が遅れて読む）。スマホには出ず、行の文だけになる
import "@/features/tasks/ui/proposal/ToolCards.css";
import { Hourglass } from "lucide-react";
import { formatTaskNumber } from "@shared/chat/chatTask";
import { waitsMarkOf, type AddedWaits } from "@shared/tasks/tools";
import { TaskNumberChip, useActionButton, useKnownChat } from "@/features/chat/ui";
import type { ToolRowProps } from "@/features/conversation/ui";
import { useProjects } from "@/features/projects/ui";
import { useTaskDetail } from "@/features/tasks/ui/stores";
import { useLostWaits } from "./lostWaits";
import { removeTaskWaits } from "./waitActions";
import { waitsCardStateOf } from "./waitsCardModel";

/**
 * edit_task の add_waits: 「0145 に 0126・0143 の完了待ちを付けました［外す］」。どのタスクのどの待ちかは結果の印から読む
 * （共通のチャットはほかのプロジェクトのタスクにも付けるので、チャットのプロジェクトやいまのタスクからは決めない）
 */
export function WaitsToolCard({ call, content }: ToolRowProps) {
  const added = waitsMarkOf(content);
  return added && <AddedRow added={added} chatId={call.use.chat_id} />;
}

function AddedRow({ added, chatId }: { added: AddedWaits; chatId: number }) {
  const { projectId, number } = added;
  const waiter = useTaskDetail(projectId, number);
  const chat = useKnownChat(chatId);
  const { projectName } = useProjects();
  const action = useActionButton();
  const now = waiter.data?.task.waits ?? [];
  const lost = useLostWaits(added.waits.map((w) => w.id), now, waiter);
  const state = waitsCardStateOf(added, now, lost);
  const project = chat && chat.project_id !== projectId ? projectName(projectId) : "";
  return (
    <p className="task-tool-note">
      <Hourglass size={13} className="muted" aria-hidden />
      {project && <span>{project}</span>}
      <TaskNumberChip className="task-number-chip" projectId={projectId} number={number} />
      <span>に {added.waits.map((w) => formatTaskNumber(w.number)).join("・")} の完了待ちを付けました</span>
      {state.kind === "on" && state.only && <span className="muted">（いまは {state.only.map(formatTaskNumber).join("・")} だけ付いています）</span>}
      {state.kind === "on" && (
        <button
          type="button"
          className="link-button"
          title="いま付いた完了待ちを外す（前から付いていた相手は外しません）"
          disabled={action.pending()}
          onClick={() => action.press("", () => removeTaskWaits(projectId, number, state.ids), "完了待ちを外せませんでした")}
        >
          外す
        </button>
      )}
      {state.kind === "gone" && <span className="muted">（いまは付いていません）</span>}
    </p>
  );
}
