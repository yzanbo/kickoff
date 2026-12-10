import "./ChatLabel.css";
import type { ReactNode } from "react";
import { chatLabelParts, type ChatLabelSource } from "@shared/chat/chatLabel";
import { formatTaskNumber, type ChatTask } from "@shared/chat/chatTask";
import { TagButton } from "@/foundation/ui/kit/Tag";
import { open } from "@/foundation/ui/navigation/open";
import { TaskStateBadge, TaskStateChip } from "./ChatTaskState";

/** タスクの番号（名前の前に薄く。名前の文の先頭に置けば、名前を省略しても切れずに残る） */
export function TaskNumber({ task }: { task: Pick<ChatTask, "number"> }) {
  return <span className="chat-task-number">{formatTaskNumber(task.number)}</span>;
}

/**
 * チャットの名前（画面に出す名前はこれで描く。文だけの所は @shared/chat/chatLabel の chatLabelText）。
 * タスクにつながっていれば前に番号（薄め）・後ろに状態のバッジを添え、狭いときは名前だけを省略する（番号とバッジは切らない）。
 * タスクのないチャットと withTask が false（どのタスクかが見出しなどにもう出ている所）は、名前の文だけを返す
 */
export function ChatLabel({ chat, withTask = true }: { chat: ChatLabelSource; withTask?: boolean }) {
  const parts = chatLabelParts(chat, "ui");
  if (!withTask || !chat.task || parts.state === null) return parts.name;
  return (
    <span className="chat-label">
      <TaskNumber task={chat.task} />
      <span className="chat-label-name">{parts.name}</span>
      <TaskStateBadge state={parts.state} />
    </span>
  );
}

/**
 * 見出しの名前の前後に置くタスクの番号と状態（どちらもチップで、押すとツールパネルのタスクでそのタスクを開く）。children は名前の部品。
 * タスクのないチャットは children だけ（見出しの並べ方は使う側の行のまま）
 */
export function ChatTaskChips({ chat, children }: { chat: { project_id: number; task: Pick<ChatTask, "number" | "state"> | null }; children: ReactNode }) {
  const task = chat.task;
  if (!task) return children;
  const number = formatTaskNumber(task.number);
  const tip = `タスク ${number} を開く`;
  const openTask = () => open({ kind: "task", projectId: chat.project_id, number: task.number });
  return (
    <>
      <TagButton className="chat-task-number-chip" data-tip={tip} onClick={openTask}>
        {number}
      </TagButton>
      {children}
      <TaskStateChip state={task.state} data-tip={tip} onClick={openTask} />
    </>
  );
}
