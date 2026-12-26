import "./ChatLabel.css";
import type { ReactNode } from "react";
import { chatLabelParts, type ChatLabelSource } from "@shared/chat/chatLabel";
import { taskNumberLabel, type ChatTask } from "@shared/chat/chatTask";
import { TagButton } from "@/foundation/ui/kit/Tag";
import { cx } from "@/foundation/ui/lib/cx";
import { open } from "@/foundation/ui/navigation/open";
import { TaskStateBadge, TaskStateChip } from "./ChatTaskState";
import { TaskWaitChip } from "./TaskWaitChip";

/** タスクの番号（名前の前に薄く。名前の文の先頭に置けば、名前を省略しても切れずに残る。中身は chatLabelParts の task.number） */
function TaskNumber({ number }: { number: string }) {
  return <span className="chat-task-number">{number}</span>;
}

/**
 * チャットの名前（画面に出す名前はこれで描く。文だけの所は @shared/chat/chatLabel の chatLabelText）。タスクにつながっていれば前に番号（薄め）・後ろに状態のバッジを添える。
 * - 既定: 1 行に並べ、狭いときは名前だけを省略する（番号とバッジは切らない）
 * - nameClassName: 番号と名前をその入れ物に入れ、状態のバッジは入れ物の外の後ろに置く（名前を 2 行で省く・チップに収めるなど、折り返し・省き方を使う側の CSS で決める所。
 *   番号は名前の文の頭なので省いても残り、バッジは省く名前と一緒に切れない。ボードのカード・子チャットのカード・チャットのチップ）
 * タスクのないチャットと withTask が false（どのタスクかが見出しなどにもう出ている所）は、名前の文だけ（nameClassName があればその入れ物に入れる）。
 * project: ほかのプロジェクトと区別が要る所（全プロジェクトの画面・⌘K・共通のチャット）で、番号の前に付けるプロジェクトの名前（「kickoff 0063」）
 */
export function ChatLabel({ chat, withTask = true, nameClassName, project = null }: { chat: ChatLabelSource; withTask?: boolean; nameClassName?: string; project?: string | null }) {
  const parts = chatLabelParts(chat, "ui", { project });
  const task = withTask ? parts.task : null;
  if (nameClassName !== undefined) {
    return (
      <>
        <span className={nameClassName}>
          {task && <TaskNumber number={task.number} />}
          {parts.name}
        </span>
        {task && <TaskStateBadge state={task.state} />}
      </>
    );
  }
  if (!task) return parts.name;
  return (
    <span className="chat-label">
      <TaskNumber number={task.number} />
      <span className="chat-label-name">{parts.name}</span>
      <TaskStateBadge state={task.state} />
    </span>
  );
}

/** 下書き（送る前の新しいチャット）の名前。送るとつなぐタスクがあれば、チャットの行と同じ番号を前に付ける（タスクのいまの状態は下書きが持たないので出さない） */
export function DraftLabel({ name, task }: { name: string; task: Pick<ChatTask, "number"> | null }) {
  if (!task) return name;
  return (
    <span className="chat-label">
      <TaskNumber number={taskNumberLabel(task.number, null)} />
      <span className="chat-label-name">{name}</span>
    </span>
  );
}

/** 押すとツールパネルのタスクでそのタスクを開くチップの説明と操作（番号のチップと状態のチップで同じ。label は番号の書き方） */
const taskOpener = (projectId: number, number: number, label: string) => ({
  "data-tip": `タスク ${label} を開く`,
  onClick: () => open({ kind: "task", projectId, number }),
});

/**
 * タスクの番号のチップ（「0063」。押すとツールパネルのタスクでその 1 件を開く。見出し・確かめのカード・つないだ行で同じ部品）。
 * project: ほかのプロジェクトと区別が要る所（共通のチャットに出す、ほかのプロジェクトの確かめ）で前に付けるプロジェクトの名前（「kickoff 0063」）。
 * className: 置く所のクラス（文字の大きさを --chat-task-number-fs で変える。会話の中のカードは会話の倍率つき）
 */
export function TaskNumberChip({ projectId, number, project = null, className }: { projectId: number; number: number; project?: string | null; className?: string }) {
  const label = taskNumberLabel(number, project);
  return (
    <TagButton className={cx("chat-task-number-chip", className)} {...taskOpener(projectId, number, label)}>
      {label}
    </TagButton>
  );
}

/**
 * 見出しの名前の前後に置くタスクの番号と状態・完了待ち（どれもチップで、押すとツールパネルのタスクでそのタスクを開く）。children は名前の部品。
 * タスクのないチャットは children だけ（見出しの並べ方は使う側の行のまま）
 */
export function ChatTaskChips({ chat, children }: { chat: { project_id: number; task: Pick<ChatTask, "number" | "state" | "waits"> | null }; children: ReactNode }) {
  const task = chat.task;
  if (!task) return children;
  return (
    <>
      <TaskNumberChip projectId={chat.project_id} number={task.number} />
      {children}
      <TaskStateChip state={task.state} {...taskOpener(chat.project_id, task.number, taskNumberLabel(task.number, null))} />
      <TaskWaitChip projectId={chat.project_id} task={task} />
    </>
  );
}
