import "./TaskChats.css";
import { useState, type MouseEvent } from "react";
import { FileText, MessageSquare, MessagesSquare, PanelRight, Plus, X } from "lucide-react";
import { FILE_CHAT_NOTE } from "@shared/chat/chatTask";
import { STATE_LOOKS, summarizeStates } from "@shared/chat/stateLooks";
import type { Chat } from "@shared/chat/types";
import type { TaskDetail } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { ArchivedFold } from "@/foundation/ui/kit/ArchivedFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { ChatLabel, ChatStateCounts, ChatStateMark, openChat, StatusSlot, useChatStates } from "@/features/chat/ui";
import { openTaskChat, unlinkChatFromTask } from "@/features/tasks/ui/chatLinkActions";
import { chatsHeadNoteOf, chatsOfTops, taskChatSections, unlinkOf, type ChatsHeadNote, type ChatTop } from "@/features/tasks/ui/taskChatModel";
import type { TaskNav } from "@/features/tasks/ui/taskNav";
import { ChatLinkButton } from "./ChatLinkButton";
import { useSectionFold } from "./sections/useSectionFold";

interface RowActions {
  /** 描いている 1 件のタスクの番号 */
  taskNumber: number;
  onUnlink: (chat: Chat) => void;
  onMenu: (e: MouseEvent, chat: Chat) => void;
}

/**
 * チャットの 1 行（状態の印・名前（押すと開く）・状態の名前・外す ×。ファイルのチャットと子チャットには × を出さない）。右クリックで開く・外す。
 * 名前にはタスクの番号と状態を添えない（このタスクのチャットなので、見出しと重なる。taskNumber と違えば添える）
 */
function ChatRow({ chat, taskNumber, onUnlink, onMenu }: RowActions & { chat: Chat }) {
  const { stateOf } = useChatStates();
  return (
    <li className="task-chat" onContextMenu={(e) => onMenu(e, chat)}>
      <button type="button" className="list-item task-chat-open" onClick={() => openChat(chat)}>
        <ChatStateMark chat={chat} />
        <span className="task-chat-name">
          <ChatLabel chat={chat} withTask={chat.task?.number !== taskNumber} />
        </span>
        <span className="task-chat-state muted">{STATE_LOOKS[stateOf(chat)].label}</span>
      </button>
      {unlinkOf(chat) === true && <IconButton className="task-chat-unlink" icon={X} size="xs" iconSize={12} label="タスクから外す" onClick={() => onUnlink(chat)} />}
    </li>
  );
}

/** 畳んだ「チャット」の欄の見出しの右の、中の様子（色の印と文字。文字は狭ければ省き、乗せると全文） */
function HeadNote({ note }: { note: ChatsHeadNote }) {
  if ("text" in note) return <span className="task-section-note">{note.text}</span>;
  return (
    <span className="task-chats-states" title={note.marks.map((m) => m.text).join("・")}>
      {note.marks.map((m) => (
        <span key={m.state} className="task-chats-state">
          <StatusSlot state={m.state} />
          {m.text}
        </span>
      ))}
    </span>
  );
}

/** 畳んだまとまり（子チャット・ファイルのチャット）の見出しの、状態ごとの印と数 */
function GroupCounts({ chats, label }: { chats: readonly Chat[]; label: string }) {
  const { stateOf } = useChatStates();
  return (
    <span className="task-chats-group-states">
      <ChatStateCounts counts={summarizeStates(chats.map(stateOf)).counts} label={`${label}の様子`} />
    </span>
  );
}

/** 上に並ぶチャットと、その下に畳む子チャット（親から引き継いだもの。開閉は覚えない） */
function TopRows({ top, open, onToggle, ...actions }: RowActions & { top: ChatTop; open: boolean; onToggle: () => void }) {
  return (
    <>
      <ChatRow chat={top.chat} {...actions} />
      {top.children.length > 0 && (
        <li className="task-chat-children">
          <FoldSection look={FOLD_ROW} icon={MessagesSquare} label="子チャット" count={top.children.length} open={open} onToggle={onToggle} actions={!open && <GroupCounts chats={top.children} label="子チャット" />}>
            <ul className="task-chats">
              {top.children.map((child) => (
                <ChatRow key={child.id} chat={child} {...actions} />
              ))}
            </ul>
          </FoldSection>
        </li>
      )}
    </>
  );
}

/**
 * 「チャット」の欄: 直につないだチャット（その下に子チャットを畳む）→ ファイルのチャット（はじめ畳む）→ アーカイブ済み（はじめ畳む）。
 * 「＋」でこのタスクにつながる新しいチャットを始め（送るとつながる）、🔗 でいまあるチャットをつなぎ、× か右クリックで外す。
 * 畳んでいるあいだは、見出しに中の様子（状態ごとの数）を出す（開いていれば行に出るので、件数だけ）。
 * 並びは知らせ chat で直り、入った・出たは 1 件を取り直す（stores）
 */
export function TaskChats({ nav, detail }: { nav: TaskNav; detail: TaskDetail }) {
  const filesFold = useFold("tasks", "detail:chats:files", { defaultOpen: false });
  // 子チャットを開いている上のチャット（覚えない。ファイルの欄の開いたフォルダと同じ）
  const [opened, setOpened] = useState<readonly number[]>([]);
  const menu = useContextMenu<Chat>();
  const { stateOf } = useChatStates();
  const { projectId } = nav;
  const { task } = detail;
  const fold = useSectionFold(projectId, task, "chats", false);
  const sections = taskChatSections(detail.chats);
  const actions: RowActions = { taskNumber: task.number, onUnlink: (chat) => void unlinkChatFromTask(projectId, task.number, chat), onMenu: menu.open };
  const toggle = (id: number) => setOpened((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const tops = (list: readonly ChatTop[]) =>
    list.map((top) => <TopRows key={top.chat.id} top={top} open={opened.includes(top.chat.id)} onToggle={() => toggle(top.chat.id)} {...actions} />);
  const target = menu.menu?.value;
  const unlink = target ? unlinkOf(target) : null;
  return (
    <FoldSection
      look={FOLD_ROW}
      icon={MessageSquare}
      label="チャット"
      count={fold.open ? sections.count : undefined}
      open={fold.open}
      onToggle={fold.toggle}
      actions={
        <>
          <ChatLinkButton projectId={projectId} task={task} />
          <IconButton icon={Plus} size="sm" iconSize={13} label="このタスクの新しいチャット" onClick={() => openTaskChat(projectId, task)} />
          {!fold.open && <HeadNote note={chatsHeadNoteOf([...chatsOfTops(sections.direct), ...chatsOfTops(sections.files)].map(stateOf), sections.archived.length)} />}
        </>
      }
    >
      {detail.chats.length === 0 && (
        <p className="task-detail-note muted small">
          「＋」でこのタスクの新しいチャットを始め、鎖のボタンで同じプロジェクトのチャットをつなげます。つないだチャットの子チャットと、タスクのフォルダの中のファイルのチャットも、ここに並びます。
        </p>
      )}
      {sections.direct.length > 0 && <ul className="task-chats">{tops(sections.direct)}</ul>}
      {sections.files.length > 0 && (
        <FoldSection
          look={FOLD_ROW}
          icon={FileText}
          label="ファイルのチャット"
          count={sections.files.length}
          open={filesFold.open}
          onToggle={filesFold.toggle}
          actions={!filesFold.open && <GroupCounts chats={chatsOfTops(sections.files)} label="ファイルのチャット" />}
        >
          <ul className="task-chats">{tops(sections.files)}</ul>
        </FoldSection>
      )}
      <ArchivedFold place="tasks" foldKey="detail:chats:archived" count={sections.archived.length} indent>
        <ul className="task-chats">
          {sections.archived.map((chat) => (
            <ChatRow key={chat.id} chat={chat} {...actions} />
          ))}
        </ul>
      </ArchivedFold>
      {menu.menu && target && (
        <PopupMenu at={menu.menu.at} label="チャットの操作" onClose={menu.close}>
          <MenuItem onSelect={() => openChat(target)}>
            <PanelRight size={14} /> 開く
          </MenuItem>
          {unlink !== null && (
            <MenuItem disabled={!unlink} title={unlink ? undefined : FILE_CHAT_NOTE} onSelect={() => actions.onUnlink(target)}>
              <X size={14} /> タスクから外す
            </MenuItem>
          )}
        </PopupMenu>
      )}
    </FoldSection>
  );
}
