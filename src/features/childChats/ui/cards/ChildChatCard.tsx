import "./ChildChatCard.css";
import { ChevronRight, GitBranch, MessageCircle } from "lucide-react";
import { chatRunSpec } from "@shared/ai/runSpec";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { Chat } from "@shared/chat/types";
import { hasFreshReply } from "@shared/childChats/cards";
import { CARD_LINE_LABELS, cardActionOf, cardLineOf, isFoldedCard } from "@shared/childChats/cardModel";
import { cx } from "@/foundation/ui/lib/cx";
import { TICK_ACTIVITY, useTicker } from "@/foundation/ui/hooks/useTicker";
import { formatClock, formatDuration, formatFullStamp, relativeTime } from "@/foundation/ui/lib/time";
import { formatTokens } from "@/foundation/ui/lib/format";
import { RunSpecBadge, useModels } from "@/features/ai/ui";
import { ChatStateMark, chatTitle, openChat, openKey, toolText, useApprovals, useChatStates, useKnownChat, useTimelineOpen } from "@/features/chat/ui";
import { useChildCard } from "./childCards";
import { ChildCardActions } from "./ChildCardActions";
import { GrandchildRows } from "./GrandchildRows";

/** フォルダの名前（パスの最後の部分） */
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * 親の流れの中の、子チャットのカード（聞いた記録の区切りの下にぶら下がる）。閉じたままで、名前・動かし方の札・状態・時刻と、
 * 状態で替わる 2 行目（聞かれていること / いまの動き / 失敗の理由 / 結論の書き出し）を出す。上の 2 行のどこを押しても、設定の開き方で子チャットを開く。
 * アーカイブした・親へ渡し終えた子チャットは 1 行に畳む（押すと広がる）。回答待ちは枠ごと赤で囲む。
 * 中身は、チャットの行・回答待ちの一覧・コアが作る要約（useChildCard）から作る（子チャットの記録は読まない）
 */
export function ChildChatCard({ chat, parentId }: { chat: Chat; parentId: number }) {
  const { stateOf } = useChatStates();
  const state = stateOf(chat);
  const approval = useApprovals().find((a) => a.chat_id === chat.id) ?? null;
  const card = useChildCard(parentId, chat.id) ?? null;
  const parent = useKnownChat(parentId);
  const models = useModels(chat.provider);
  const parentModels = useModels(parent?.provider);
  const archived = Boolean(chat.archived_at);
  const running = state === "running";
  // 作業中は、かかっている時間の表示を進める
  useTicker(running ? TICK_ACTIVITY : null);
  // 畳んだカードを広げたか（流れの見え方の店。行が窓から外れて戻っても広げたまま）
  const [expanded, setExpanded] = useTimelineOpen(parentId, openKey.childCard(chat.id));
  const foldable = isFoldedCard(state, card, archived);
  const folded = foldable && !expanded;
  const line = cardLineOf({ state, approval, card, error: chat.error, describeTool: (name, input) => toolText().describeTool(name, input) });
  const action = cardActionOf(state, card, archived);
  const spec = chatRunSpec(chat, card?.runtime ?? null, models);
  const parentSpec = parent ? chatRunSpec(parent, null, parentModels) : null;
  const look = STATE_LOOKS[state];
  const title = chatTitle(chat.title);
  const lastAt = card?.last_activity_at ?? chat.active_at;
  const startedAt = chat.turn_started_at ?? chat.created_at;
  // 作業中は「始めた時刻〜 · かかっている時間」、待っている・終わったものは最後に動いてからの時間（どのくらい放っておいたか）
  const time = running ? `${formatClock(startedAt)}〜 · ${formatDuration(Math.max(0, Date.now() - Date.parse(startedAt)))}` : relativeTime(lastAt);
  const details = [
    `作った時刻 ${formatFullStamp(chat.created_at)}`,
    `最後の動き ${formatFullStamp(lastAt)}`,
    chat.context_tokens !== null ? `コンテキスト ${formatTokens(chat.context_tokens)} tokens` : null,
    card?.origin_note ?? null,
    (card?.ai_generation ?? 0) > 0 ? "AI が作った子チャット" : null,
  ].filter(Boolean);
  const open = () => openChat(chat);
  return (
    <div className={cx("child-card", `child-${state}`, folded && "folded", state === "needs_input" && "calling")} data-child-chat={chat.id}>
      <div
        className="child-card-top"
        role="button"
        tabIndex={0}
        data-tip={folded ? `子チャット「${title}」を広げる` : `子チャット「${title}」を開く`}
        onClick={() => (folded ? setExpanded(true) : open())}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          if (folded) setExpanded(true);
          else open();
        }}
      >
        <div className="child-card-head">
          {folded && <ChevronRight size={13} className="child-card-chevron" aria-hidden />}
          <span className="child-card-icon" aria-hidden>
            <MessageCircle size={11} />
          </span>
          <span className="child-card-kind">子チャット</span>
          <span className="child-card-name">{title}</span>
          {!folded && <RunSpecBadge spec={spec} parent={parentSpec} />}
          <span className={cx("child-card-state", `child-${state}`)}>
            <ChatStateMark chat={chat} />
            {archived ? "アーカイブ済み" : folded ? "親チャットに渡しました" : look.label}
          </span>
          <span className="child-card-time" data-tip={details.join("\n")}>
            {time}
          </span>
        </div>
        {/* 2 行目は 1 行の高さに決める（作業中に中身が替わっても流れが動かない）。出すものがない（返答なしで終わった）ときだけ行ごと出さない */}
        {!folded && line && (
          <div className="child-card-line">
            <span className="child-card-label tag">{CARD_LINE_LABELS[line.kind]}</span>
            <span className={cx("child-card-text", line.kind === "activity" && "mono")} data-tip={line.text}>
              {line.text}
            </span>
          </div>
        )}
      </div>
      {!folded && (
        <>
          {parent && chat.worktree_path && chat.worktree_path !== parent.worktree_path && (
            <div className="child-card-note">
              <GitBranch size={11} aria-hidden />
              {chat.branch ?? baseName(chat.worktree_path)}（ワークツリー）
            </div>
          )}
          <GrandchildRows chat={chat} parentSpec={spec} />
          {card?.handed && (
            <div className={cx("child-card-note", hasFreshReply(card) && "fresh")}>{hasFreshReply(card) ? "● このあと新しい答えがあります（まだ渡していない）" : "✓ 親チャットに渡しました"}</div>
          )}
          <ChildCardActions chat={chat} state={state} action={action} card={card} onFold={foldable ? () => setExpanded(false) : undefined} />
        </>
      )}
    </div>
  );
}
