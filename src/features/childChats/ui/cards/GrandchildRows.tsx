import "./GrandchildRows.css";
import { chatRunSpec, type RunSpec } from "@shared/ai/runSpec";
import { chatLabelText } from "@shared/chat/chatLabel";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { Chat } from "@shared/chat/types";
import { childDepthLabel } from "@shared/childChats/childDepth";
import { CARDS_PER_HOST, splitCards } from "@shared/childChats/cardModel";
import { cx } from "@/foundation/ui/lib/cx";
import { RunSpecBadge, useModels } from "@/features/ai/ui";
import { ChatStateMark, chatTitle, openChat, TaskNumber, TaskStateBadge, useChatStates, useChildChats } from "@/features/chat/ui";
import { useChildCard } from "./childCards";

/**
 * 子チャットのカードの中の、その下の子チャット（親の流れから見た孫）の行: 「└ 名前 · 孫 · 動かし方のバッジ · 状態」。
 * 見てほしい順に CARDS_PER_HOST 件まで出し、残りは「ほか n 件」（押すと、その子チャットを開く。孫のカードは子チャットの流れに出る）。
 * 回答待ちの行は、地を回答待ちの色にする。行を押すと、その孫を設定の開き方で開く。アーカイブした孫は数えない
 */
export function GrandchildRows({ chat, parentSpec }: { chat: Chat; parentSpec: RunSpec }) {
  const children = useChildChats().get(chat.id);
  const { stateOf } = useChatStates();
  if (!children?.length) return null;
  const { shown, more } = splitCards(children, stateOf, CARDS_PER_HOST);
  return (
    <ul className="child-card-rows" aria-label="この子チャットの子チャット">
      {shown.map((c) => (
        <GrandchildRow key={c.id} chat={c} parentSpec={parentSpec} />
      ))}
      {more.length > 0 && (
        <li>
          <button type="button" className="link-button child-card-more" data-tip="子チャットを開いて、流れの中のカードで見る" onClick={() => openChat(chat)}>
            ほか {more.length} 件
          </button>
        </li>
      )}
    </ul>
  );
}

function GrandchildRow({ chat, parentSpec }: { chat: Chat; parentSpec: RunSpec }) {
  const { stateOf } = useChatStates();
  const state = stateOf(chat);
  const models = useModels(chat.provider);
  // 孫の要約（その親 = 子チャットごとの店。孫があるときだけ読む）。推論の深さを実際の値・予定で出す（子チャットのカードと同じ決め方）
  const card = useChildCard(chat.parent_chat_id, chat.id);
  const title = chatTitle(chat.title);
  return (
    <li>
      <button type="button" className={cx("child-card-row", state === "needs_input" && "calling")} data-tip={`${childDepthLabel(2)}「${chatLabelText(chat, "ui")}」を開く`} onClick={() => openChat(chat)}>
        <span className="child-card-row-name">
          {chat.task && <TaskNumber task={chat.task} />}
          {title}
        </span>
        {chat.task && <TaskStateBadge state={chat.task.state} />}
        <span className="child-card-row-kind">{childDepthLabel(2)}</span>
        <RunSpecBadge spec={chatRunSpec(chat, card?.runtime ?? null, models, card?.effort ?? null)} parent={parentSpec} />
        <span className={cx("child-card-state", `child-${state}`)}>
          <ChatStateMark chat={chat} />
          {STATE_LOOKS[state].label}
        </span>
      </button>
    </li>
  );
}
