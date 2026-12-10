// チャットのツールの行の下に出す部品（会話の画面の拡張点 toolRowViews の Card。contributes.ts が遅れて読む）。スマホには出ず、行の文だけになる
import "./ToolCards.css";
import { ClipboardList } from "lucide-react";
import { proposalIdOf } from "@shared/tasks/tools";
import { TaskNumberChip, useActionButton, useKnownChat } from "@/features/chat/ui";
import type { ToolRowProps } from "@/features/conversation/ui";
import { useProjects } from "@/features/projects/ui";
import { unlinkChatFromTask } from "@/features/tasks/ui/chatLinkActions";
import { useTaskProposal } from "@/features/tasks/ui/stores";
import { ProposalCard } from "./ProposalCard";
import { linkRowOf } from "./proposalModel";

/**
 * propose_task: 結果の文の確かめ ID から、いまの確かめを読んで出す（押せる・押したあと。もうない・読めなければ理由を 1 行）。
 * 共通のチャットからほかのプロジェクトへ出した確かめは、番号の前にそのプロジェクトの名前を付ける（「kickoff 0063」）
 */
export function ProposalToolCard({ call, content }: ToolRowProps) {
  const { data, error } = useTaskProposal(proposalIdOf(content));
  const chat = useKnownChat(call.use.chat_id);
  const { projectName } = useProjects();
  if (data === null) return <p className="task-tool-note muted">この確かめはもうありません（タスクを消したため）</p>;
  if (!data) return error ? <p className="task-tool-note muted">確かめを読めませんでした（{error}）</p> : null;
  const project = chat && chat.project_id !== data.project_id ? projectName(data.project_id) || null : null;
  return <ProposalCard proposal={data} showTarget project={project} />;
}

/**
 * link_chat: つないだら「0063 につなぎました［外す］」（いまもそのタスクにつながっていれば人が外せる。ほかへ移った・外れたらそう添える）、
 * 外したら「0063 から外しました」。番号のチップを押すとタスクを開く
 */
export function LinkToolCard({ call, input }: ToolRowProps) {
  const chat = useKnownChat(call.use.chat_id);
  const action = useActionButton();
  const row = linkRowOf(input, chat?.task ?? null);
  if (!chat || !row) return null;
  const projectId = chat.project_id;
  return (
    <p className="task-tool-note">
      <ClipboardList size={13} className="muted" aria-hidden />
      <TaskNumberChip className="task-number-chip" projectId={projectId} number={row.number} />
      <span>{row.action === "unlink" ? "から外しました" : "につなぎました"}</span>
      {row.canUnlink && (
        <button
          type="button"
          className="link-button"
          title="このチャットをタスクから外す（ここから引き継いでいた子チャットも外れます）"
          disabled={action.pending()}
          onClick={() => action.press("", () => unlinkChatFromTask(projectId, row.number, chat), "チャットをタスクから外せませんでした")}
        >
          外す
        </button>
      )}
      {row.movedTo !== null && (
        <span className="muted">
          （いまは <TaskNumberChip className="task-number-chip" projectId={projectId} number={row.movedTo} /> につながっています）
        </span>
      )}
      {row.gone && <span className="muted">（いまはつながっていません）</span>}
    </p>
  );
}
