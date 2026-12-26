import { useId, type MouseEvent } from "react";
import type { Chat } from "@shared/chat/types";
import type { ChatTaskProgress } from "@shared/chat/chatProgress";
import { taskTitle } from "@shared/chat/chatTask";
import { cx } from "@/foundation/ui/lib/cx";
import { relativeTime } from "@/foundation/ui/lib/time";
import { ROW_PROGRESS_HOST } from "@/foundation/ui/kit/RowProgress";
import { TagButton } from "@/foundation/ui/kit/Tag";
import type { OptionProps } from "@/foundation/ui/kit/list/useRovingList";
import { ChatLabel, ChatProgress, ChatStateMark, TaskWaitMark } from "@/features/chat/ui";
import { ChildDepthMark } from "@/features/childChats/ui";
import { useProjects } from "@/features/projects/ui";
import { PaletteChatChips, PaletteProjectMark } from "@/features/chatList/ui/PaletteChatParts";
import type { ActiveChatsListState } from "./useActiveChatsList";

/** 行の見せ方（置き方とまとまりが決める） */
export interface ActiveChatRowLook {
  /** 行にプロジェクト名を出す（まとめないで、いくつかのプロジェクトが混ざるとき） */
  showProject: boolean;
  /** タスクのチップと完了待ちの砂時計を出す（タスク別では枠の見出しに出ているので出さない） */
  showTask: boolean;
  /** タスクの枠の中の行（枠の見た目のクラスを付ける） */
  inTask: boolean;
}

interface ActiveChatRowProps {
  chat: Chat;
  list: ActiveChatsListState;
  look: ActiveChatRowLook;
  /** 行の背景に塗る進み（一覧の中で、作業を頼まれたチャットにいちばん近い行だけ） */
  progress: ChatTaskProgress | null;
  option?: OptionProps;
  active?: boolean;
}

/**
 * 状態ごとの一覧の 1 行（どの置き方・まとめ方でも同じ中身）: 状態の印・子チャットの深さ・名前・完了待ちの砂時計・グループと作業場所のチップ・タスクのチップ・
 * プロジェクト名・最近動いた時刻。行のどこを押してもチャットを開く。
 * 「チャットを開く」ボタン（印・名前・チップ。キーボードでたどる所）とタスクのチップのボタンは並べ、入れ子にしない。
 * タスクのチップはマウスで押すもの（キーボードではチャットを開いてからタスクへ行く）なので、↑↓ でたどらない（tabIndex -1）。
 * option を渡すと li role="option"（⌘⇧A の listbox の中）、渡さなければ div
 */
export function ActiveChatRow({ chat, list, look, progress, option, active = false }: ActiveChatRowProps) {
  const { projectName } = useProjects();
  const time = relativeTime(chat.active_at, { style: "short" });
  const task = look.showTask ? chat.task : null;
  const progressId = useId();
  const openTask = (e: MouseEvent) => {
    // 行の「開く」に伝えない
    e.stopPropagation();
    list.openTask(chat);
  };
  const body = (
    <>
      <button type="button" className="active-chat-open" aria-describedby={progress ? progressId : undefined}>
        {/* サイドバーの行と同じ状態の印 */}
        <ChatStateMark chat={chat} />
        {/* 子チャットも親の外に 1 行で並ぶので、深さのバッジ（「子」「孫」）を付ける */}
        {chat.parent_chat_id !== null && <ChildDepthMark chat={chat} />}
        <span className="palette-label">
          <ChatLabel chat={chat} withTask={false} />
        </span>
        <TaskWaitMark task={task} look="icon" />
        <PaletteChatChips chat={chat} />
      </button>
      {task && (
        <TagButton className="active-chat-task" tabIndex={-1} data-tip={`タスク ${taskTitle(task)} を開く`} onClick={openTask}>
          {taskTitle(task)}
        </TagButton>
      )}
      <span className="palette-hint">
        {look.showProject && <PaletteProjectMark projectId={chat.project_id} />}
        <span className="palette-hint-text">{look.showProject ? `${projectName(chat.project_id)} · ${time}` : time}</span>
      </span>
      <ChatProgress progress={progress} labelId={progressId} />
    </>
  );
  const className = cx("palette-item active-chat-row", active && "active", look.inTask && "active-chat-in-task", progress && ROW_PROGRESS_HOST);
  if (option) {
    return (
      <li role="option" className={className} {...option} onClick={() => list.openRow(chat)}>
        {body}
      </li>
    );
  }
  return (
    <div className={className} onClick={() => list.openRow(chat)}>
      {body}
    </div>
  );
}
