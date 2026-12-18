import "./ChatLinkButton.css";
import { Link } from "lucide-react";
import { useState } from "react";
import { TASK_LINK_LABELS, taskTitle } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { TaskSummary } from "@shared/tasks/types";
import { cx } from "@/foundation/ui/lib/cx";
import { relativeTime } from "@/foundation/ui/lib/time";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { hoverSelect, useRovingList } from "@/foundation/ui/kit/list/useRovingList";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { SearchField } from "@/foundation/ui/kit/SearchField";
import { ChatLabel, ChatStateMark, useProjectChatsWithNoteChats } from "@/features/chat/ui";
import { linkChatToTask } from "@/features/tasks/ui/chatLinkActions";
import { chatsToPick } from "@/features/tasks/ui/taskChatModel";

/** 一覧に出すチャットの数（探せば、それより前のものも出る） */
const MAX_ROWS = 50;

/** 選ぶ一覧の 2 行目（つながっているタスクと、最後に動いた時刻） */
function pickNote(chat: Chat): string {
  const time = relativeTime(chat.active_at);
  return chat.task ? `${taskTitle(chat.task)} の${TASK_LINK_LABELS[chat.task.link]} · ${time}` : time;
}

/** 選ぶ一覧（開いている間だけ描く。閉じている間はチャットの一覧の変化で描き直さない） */
function ChatPickList({ projectId, task, onPick }: { projectId: number; task: TaskSummary; onPick: (chat: Chat) => void }) {
  const [query, setQuery] = useState("");
  const { shown, more } = chatsToPick(useProjectChatsWithNoteChats(projectId), task.number, query, MAX_ROWS);
  const nav = useRovingList({ mode: "activeDescendant", keys: shown, onPick: (chat: Chat | undefined) => chat && onPick(chat) });
  return (
    <>
      <SearchField
        autoFocus
        value={query}
        onChange={(q) => {
          setQuery(q);
          nav.setIndex(0);
        }}
        onKeyDown={nav.onKeyDown}
        placeholder="チャットの名前・タスクの番号で探す"
        label="つなぐチャットを探す"
      />
      {shown.length === 0 ? (
        <p className="muted small">つなげるチャットはありません（つなげるのは、同じプロジェクトのアーカイブしていない、親のないチャットです。子チャットは親と同じタスクになります）</p>
      ) : (
        <ul className="task-chat-pick-list">
          {shown.map((chat, i) => (
            <li key={chat.id}>
              <button type="button" className={cx("list-item task-chat-pick-row", i === nav.index && "selected")} {...hoverSelect(() => nav.setIndex(i))} onClick={() => onPick(chat)}>
                <ChatStateMark chat={chat} />
                <span className="task-chat-pick-text">
                  <span className="task-chat-pick-name">
                    <ChatLabel chat={chat} />
                  </span>
                  <span className="muted small">{pickNote(chat)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <p className="muted small">ほかに {more} 件（探すと出ます）</p>}
    </>
  );
}

/**
 * 「チャット」の欄の 🔗（「＋」の左）: 同じプロジェクトの親のないチャット（ノートのチャットも。このタスクにまだつながっていないもの。子チャットは親と同じタスクになるので出さない）を選んで直につなぐ。
 * 最後に動いた順で、名前とつながっているタスクの番号で探せる（候補の一覧のキー pickerKeys で選ぶ）。ほかのタスクにつながっていれば、つなぎ替えるか確かめる
 */
export function ChatLinkButton({ projectId, task }: { projectId: number; task: TaskSummary }) {
  // 中の ref は分けて受ける（オブジェクトのまま pop.anchor を ref に渡すと React Compiler が外す）
  const { anchor, ...pop } = usePopover();
  const pick = (chat: Chat) => {
    pop.close();
    void linkChatToTask({ projectId, number: task.number, name: task.name }, chat);
  };
  return (
    <>
      <IconButton ref={anchor} icon={Link} size="sm" iconSize={13} label="チャットをつなぐ" aria-expanded={pop.open} onClick={pop.toggle} />
      {pop.open && (
        <Popover anchor={anchor} align="end" label="つなぐチャット" title="つなぐチャット" className="task-chat-pick" onClose={pop.close}>
          <ChatPickList projectId={projectId} task={task} onPick={pick} />
        </Popover>
      )}
    </>
  );
}
