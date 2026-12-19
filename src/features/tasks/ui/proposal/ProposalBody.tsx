import { ChatLabel, TaskNumberChip, useKnownChat } from "@/features/chat/ui";
import type { PressableProposal } from "./proposalModel";

/** つなぎ替える（どのチャットを、いまのタスクからこのタスクへ） */
function RelinkBody({ projectId, chatId, to }: { projectId: number; chatId: number; to: number | null }) {
  const chat = useKnownChat(chatId, { fetch: true });
  if (!chat) return null;
  const from = chat.task && chat.task.number !== to ? chat.task.number : null;
  return (
    <p className="task-proposal-text task-proposal-relink">
      <span className="task-proposal-chat">
        <ChatLabel chat={chat} />
      </span>
      {from !== null && <TaskNumberChip className="task-number-chip" projectId={projectId} number={from} />}
      {from !== null && "から"}
      {to !== null && <TaskNumberChip className="task-number-chip" projectId={projectId} number={to} />}
      {to !== null && "へ"}
    </p>
  );
}

/** 種類ごとの中身（取消の理由の欄はカードが出す） */
export function ProposalBody({ proposal: p }: { proposal: PressableProposal }) {
  const payload = p.payload;
  switch (payload.kind) {
    case "relink_chat":
      return <RelinkBody projectId={p.project_id} chatId={payload.chat_id} to={p.task_number} />;
    case "candidate_done":
      return <p className="task-proposal-text muted">番号もフォルダも作らずに、候補を完了にします。</p>;
    case "candidate_cancel":
      return null;
  }
}
