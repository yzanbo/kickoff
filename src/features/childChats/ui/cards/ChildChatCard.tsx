import "./ChildChatCard.css";
import { ChevronRight, GitBranch, MessageCircle } from "lucide-react";
import { chatLabelText } from "@shared/chat/chatLabel";
import { STATE_LOOKS } from "@shared/chat/stateLooks";
import type { Chat } from "@shared/chat/types";
import { hasFreshReply, type ChildCard } from "@shared/childChats/cards";
import { CARD_LINE_LABELS } from "@shared/childChats/cardModel";
import { cx } from "@/foundation/ui/lib/cx";
import { matchKeyOf } from "@/foundation/ui/commands";
import { opensItem } from "@/foundation/ui/kit/list/itemKeyActions";
import { RunSpecBadge } from "@/features/ai/ui";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { ChatStateMark, childCardAttach, TaskNumber, TaskStateBadge, useOptionalTimelineNav } from "@/features/chat/ui";
import { revealInParent } from "@/features/childChats/ui/askChild";
import { ChildInlineView } from "./ChildInlineView";
import { ChildCardActions } from "./ChildCardActions";
import { GrandchildRows } from "./GrandchildRows";
import { useChildChatCard } from "./useChildChatCard";
import { childChatsKeys } from "@/features/childChats/ui/keys";

/**
 * カードに乗せている間、聞いた記録の行を薄く光らせる（どの発言から聞いたかを示す。見た目だけの印なので、行の ID で要素に属性を付け外しする）
 */
function litAnchor(eventId: number | null, lit: boolean) {
  const row = eventId === null ? null : document.getElementById(`ev-${eventId}`);
  if (lit) row?.setAttribute("data-child-lit", "");
  else row?.removeAttribute("data-child-lit");
}

/** フォルダの名前（パスの最後の部分） */
const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/**
 * 親の流れの中の、子チャットのカード（聞いた記録の区切りの下にぶら下がる）。閉じたままで、名前・動かし方のバッジ・状態・時刻と、
 * 状態で替わる 2 行目（聞かれていること / いまの動き / 失敗の理由 / 結論の書き出し）を出す。上の 2 行のどこを押しても、設定の開き方で子チャットを開く。
 * アーカイブした・親へ渡し終えた子チャットは 1 行に畳む（押すと広がる）。回答待ちは枠ごと回答待ちの色で囲む。
 * 右の欄・別ウィンドウで開いている間はバッジを出し、同じ会話をもう 1 か所には開かない（別ウィンドウなら、押すとそのウィンドウを前に出す）。
 * 状態と操作は useChildChatCard（子チャットの記録は読まない）
 */
export function ChildChatCard({ chat, parentId }: { chat: Chat; parentId: number }) {
  const c = useChildChatCard(chat, parentId);
  const { state, card, folded, title, inline, inWindow, inSide, elsewhere, open } = c;
  // 乗せたときの説明の名前は、タスクの番号と状態も添える
  const label = chatLabelText(chat, "ui");
  return (
    <div
      className={cx("child-card", `child-${state}`, folded && "folded", state === "needs_input" && "calling")}
      data-child-chat={chat.id}
      data-attach={childCardAttach(chat.id)}
      onPointerEnter={() => litAnchor(chat.parent_event_id, true)}
      onPointerLeave={() => litAnchor(chat.parent_event_id, false)}
    >
      <div
        className="child-card-top"
        role="button"
        tabIndex={0}
        data-tip={folded ? `子チャット「${label}」を広げる` : inWindow ? `子チャット「${label}」の別ウィンドウを前に出す` : `子チャット「${label}」を開く（⌘ を押しながらで別ウィンドウ）`}
        onClick={(e) => open(e)}
        onKeyDown={(e) => {
          // 上の 2 行そのものにピントがあるときだけ。開くのは一覧の物と同じキー（名前を変えられないので、名前を変えるキーでも開く）、
          // 別ウィンドウで開くキーは ⌘ を押しながら押すのと同じ
          if (e.target !== e.currentTarget) return;
          const inWindow = matchKeyOf(e, childChatsKeys.openCardInWindow);
          if (!inWindow && !opensItem(e)) return;
          e.preventDefault();
          open({ metaKey: inWindow });
        }}
      >
        <div className="child-card-head">
          {folded ? (
            <ChevronRight size={13} className="child-card-chevron" aria-hidden />
          ) : (
            <IconButton
              size="xs"
              icon={ChevronRight}
              label={inline ? "流れの中で閉じる" : "流れの中で開く（読むだけ）"}
              className={cx("child-card-chevron", inline && !elsewhere && "open")}
              aria-expanded={inline && !elsewhere}
              disabled={elsewhere}
              onClick={(e) => {
                e.stopPropagation();
                c.toggleInline();
              }}
            />
          )}
          <span className="child-card-icon" aria-hidden>
            <MessageCircle size={11} />
          </span>
          <span className="child-card-kind">子チャット</span>
          {/* タスクの番号は名前の頭に（省いても残る）、状態のバッジは名前の横に */}
          <span className="child-card-name">
            {chat.task && <TaskNumber task={chat.task} />}
            {title}
          </span>
          {chat.task && <TaskStateBadge state={chat.task.state} />}
          {!folded && <RunSpecBadge spec={c.spec} parent={c.parentSpec} />}
          <span className={cx("child-card-state", `child-${state}`)}>
            <ChatStateMark chat={chat} />
            {c.archived ? "アーカイブ済み" : folded ? "親チャットに渡しました" : STATE_LOOKS[state].label}
          </span>
          {inWindow ? <span className="child-card-side tag">別ウィンドウで表示中</span> : inSide && <span className="child-card-side tag">右の欄で表示中</span>}
          <span className="child-card-time" data-tip={c.details.join("\n")}>
            {c.time}
          </span>
        </div>
        {/* 2 行目は 1 行の高さに決める（作業中に中身が替わっても流れが動かない）。出すものがない（返答なしで終わった）ときだけ行ごと出さない */}
        {!folded && c.line && (
          <div className="child-card-line">
            <span className="child-card-label tag">{CARD_LINE_LABELS[c.line.kind]}</span>
            <span className={cx("child-card-text", c.line.kind === "activity" && "mono")} data-tip={c.line.text}>
              {c.line.text}
            </span>
          </div>
        )}
      </div>
      {!folded && (
        <>
          {card?.quote && (
            <button type="button" className="child-card-quote" data-tip="聞いた記録へ移る" onClick={() => revealInParent(chat)}>
              「{card.quote}」から
            </button>
          )}
          {inline && !elsewhere && <ChildInlineView chat={chat} stamp={card?.last_activity_at ?? null} />}
          {c.parent && chat.worktree_path && chat.worktree_path !== c.parent.worktree_path && (
            <div className="child-card-note">
              <GitBranch size={11} aria-hidden />
              {chat.branch ?? baseName(chat.worktree_path)}（ワークツリー）
            </div>
          )}
          <GrandchildRows chat={chat} parentSpec={c.spec} />
          {card?.handed && <HandedNote card={card} handed={card.handed} />}
          <ChildCardActions chat={chat} state={state} action={c.action} card={card} onFold={c.fold} />
        </>
      )}
    </div>
  );
}

/**
 * 親チャットに渡したことの行（渡したあとの新しい答えがあれば、まだ渡していないと目立たせる）。
 * 渡した文が親の発言になっていれば「渡した発言へ」（入力欄に入れてまだ送っていない・送信待ちにあるうちは出さない）
 */
function HandedNote({ card, handed }: { card: ChildCard; handed: NonNullable<ChildCard["handed"]> }) {
  const nav = useOptionalTimelineNav();
  const fresh = hasFreshReply(card);
  const said = handed.parent_event_id;
  return (
    <div className={cx("child-card-note", fresh && "fresh")}>
      {fresh ? "● このあと新しい答えがあります（まだ渡していない）" : handed.via === "composer" && said === null ? "✓ 親チャットの入力欄に入れました" : "✓ 親チャットに渡しました"}
      {said !== null && (
        <button type="button" className="link-button" onClick={() => nav?.jumpTo(said)}>
          ↓ 渡した発言へ
        </button>
      )}
    </div>
  );
}
