import "./ChatLinkChip.css";
import { MessagesSquare } from "lucide-react";
import { chatLabelText } from "@shared/chat/chatLabel";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { useProjects } from "@/features/projects/ui";
import { openChat } from "@/features/chat/ui/open/openChat";
import { useOptionalChatScreen } from "@/features/chat/ui/screen/chatScreen";
import { ChatStateMark } from "@/features/chat/ui/state/ChatStateMark";
import { useChatStates } from "@/features/chat/ui/state/chatStates";
import { useKnownChat } from "@/features/chat/ui/store/knownChatHooks";
import { ChatLabel } from "./ChatLabel";

/**
 * チャットのチップ 1 つ（状態の印と名前。押すと開く: 子・兄弟チャットは設定の開き方（右の欄 / 別ウィンドウ）、親のないチャットはチャットのパネル。openChat）。
 * 共通のチャットがほかのプロジェクトに作ったチャットは、番号の前にそのプロジェクトの名前を付ける（「kickoff 0063」）
 */
function ChatLinkChip({ chat }: { chat: Chat }) {
  const { stateOf } = useChatStates();
  const { projectName } = useProjects();
  const screen = useOptionalChatScreen();
  const state = stateOf(chat);
  const kind = chat.parent_chat_id === null ? "チャット" : "子チャット";
  const project = screen && screen.projectId !== chat.project_id ? projectName(chat.project_id) : null;
  return (
    <button type="button" className={cx("child-chat-chip pill", `child-${state}`)} title={`${kind}「${chatLabelText(chat, "ui", { project })}」を開く`} onClick={() => openChat(chat)}>
      <MessagesSquare size={12} aria-hidden />
      <ChatLabel chat={chat} nameClassName="child-chat-chip-title" project={project} />
      <span className="child-chat-chip-state">
        {/* 状態の印はサイドバーの行・タブと同じ（作業中のリング・回答待ちの！・未読と失敗の点） */}
        <ChatStateMark chat={chat} />
        {STATE_LOOKS[state].label}
      </span>
    </button>
  );
}

/** ID で引いたチップ（一覧にまだ届いていない・消されたチャットは出さない） */
function ChatLinkChipOf({ id }: { id: number }) {
  const chat = useKnownChat(id);
  return chat ? <ChatLinkChip chat={chat} /> : null;
}

/**
 * 自分の発言の下に並べる、その発言の作業で AI が create_chat で作った兄弟チャット・親のないチャットのチップ（作った側の流れから見つけられるように）。
 * 子チャットは、聞いた記録の下に子チャットのカードが出るので、ここには出さない
 */
export function CreatedChatMarks({ created }: { created: readonly number[] }) {
  if (created.length === 0) return null;
  return (
    <div className="child-chat-marks">
      {created.map((id) => (
        <ChatLinkChipOf key={id} id={id} />
      ))}
    </div>
  );
}
