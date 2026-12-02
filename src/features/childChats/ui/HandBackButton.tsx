import "./HandBackButton.css";
import { useState } from "react";
import { Check, ChevronDown, ClipboardPenLine, Inbox } from "lucide-react";
import { HANDOFF_VIA_LABELS, HANDOFF_VIAS, type HandoffVia } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import { hasFreshReply } from "@shared/childChats/cards";
import { HANDOFF_AFTER_LABELS, HANDOFF_AFTERS, handoffAfterFor, type HandoffAfter } from "@shared/chat/handoff";
import { cx } from "@/foundation/ui/lib/cx";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { readSetting } from "@/foundation/ui/storage";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { useActionButton, useKnownChat } from "@/features/chat/ui";
import { useChildCard } from "./cards/childCards";
import { handOffTurn, requestHandoff } from "./handBack";
import { storage } from "./storage";

/** 渡し方ごとの説明（▾ のメニューの下の一言） */
const VIA_HINTS: Record<HandoffVia, string> = {
  composer: "親チャットの入力欄の後ろに足して、親を見せる（送るのは自分で）",
  send: "親が作業していなければすぐ送り、作業中ならいまの作業に伝える",
  queue: "親チャットの送信待ちの最後に足す（いまは送らない）",
};

/** ボタンの名前（渡したあとに新しい答えがあれば「新しい答えを渡す」） */
export const HAND_BACK_LABEL = "親チャットに渡す";
const FRESH_LABEL = "新しい答えを渡す";

/**
 * 「親チャットに渡す ▾」（子チャットのカード・作業の終わりの行・子チャットの上の帯で同じボタン）: 子チャットの作業の最後の返答を、そのまま直接の親チャットに渡す。
 * 押すと設定の渡し方（storage.settings.handBackVia。初めは入力欄に入れる = 書き足せて、取り返しがつく）と渡したあと（handBackAfter）で渡し、
 * ▾ で「渡すもの（まとめを書いてもらって渡す）」「渡し方」「渡したあと」を今回だけ選ぶ（渡したあとを先に選び、渡し方を押すと渡す）。
 * turnEventId: 渡す作業の終わりの記録（null = 渡せる答えがまだない。▾ のまとめを頼むことだけできる）。
 * look: primary = 文字の主ボタン / icon = アイコンだけ（作業の終わりの行の、ふつうの作業）
 */
export function HandBackButton({ chat, turnEventId, look, label = HAND_BACK_LABEL, className }: { chat: Chat; turnEventId: number | null; look: "primary" | "icon"; label?: string; className?: string }) {
  const menu = useContextMenu({ align: "start" });
  const [defaultVia] = useSetting(storage.settings.handBackVia);
  // ▾ のメニューで選んだ、今回だけの渡したあと（開くたびに設定の値から）
  const [after, setAfter] = useState<HandoffAfter>("keep");
  // 渡してから返るまで押せない（すばやく 2 回押しても 1 回だけ渡す）
  const action = useActionButton();
  const parent = useKnownChat(chat.parent_chat_id ?? 0);
  // 今すぐ送るは、親が作業中なら、止めずにいまの作業に伝える
  const viaLabel = (via: HandoffVia) => (via === "send" && parent?.status === "running" ? "作業中の親に伝える" : HANDOFF_VIA_LABELS[via]);
  const run = (via: HandoffVia, afterThis: HandoffAfter) => {
    if (turnEventId !== null) action.press("", () => handOffTurn(chat, turnEventId, via, afterThis), "親チャットに渡せませんでした");
  };
  const primary = look === "primary";
  const none = turnEventId === null;
  const tip = none ? "渡せる答えがまだありません（▾ から、まとめを書いてもらえます）" : `この答えをそのまま親チャットに渡す（${viaLabel(defaultVia)}。▾ で今回だけ別の渡し方）`;
  const scope = `${chat.id}-${turnEventId ?? "none"}`;
  const pressMain = () => run(defaultVia, readSetting(storage.settings.handBackAfter));
  return (
    <span className={cx("handoff-split", primary && "prominent", className)} data-hand-back={scope}>
      {primary ? (
        <button type="button" className="btn btn-primary handoff-main" data-size="sm" {...tipProps(tip)} disabled={none || action.pending()} onClick={pressMain}>
          <Inbox size={13} aria-hidden />
          <span className="handoff-main-text">{label}</span>
        </button>
      ) : (
        <IconButton size="sm" icon={Inbox} label={label} title={tip} iconSize={13} type="button" className="turn-action handoff-main" disabled={none || action.pending()} onClick={pressMain} />
      )}
      <IconButton
        size="sm"
        icon={ChevronDown}
        label="渡すもの・渡し方を選ぶ"
        title="親チャットに渡すもの・渡し方・渡したあとを、今回だけ選ぶ"
        iconSize={12}
        type="button"
        className={cx("handoff-more", primary ? "btn btn-primary" : "turn-action")}
        aria-haspopup="menu"
        aria-expanded={menu.isOpen}
        onClick={(e) => {
          e.stopPropagation();
          if (!menu.isOpen) setAfter(readSetting(storage.settings.handBackAfter));
          menu.toggle(e);
        }}
      />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="親チャットへの渡し方" ignore={`.handoff-split[data-hand-back="${scope}"] .handoff-more`} onClose={menu.close}>
          <div className="menu-label">渡すもの</div>
          <MenuItem
            className="send-target"
            disabled={chat.status === "running"}
            title={chat.status === "running" ? "子チャットが作業中のときは頼めません（終わってから）" : undefined}
            onSelect={() => void requestHandoff(chat)}
          >
            <ClipboardPenLine size={15} aria-hidden className="send-target-icon" />
            <span className="send-target-text">
              <span>まとめを書いてもらって渡す</span>
              <span className="send-target-hint">この子チャットの AI に、親チャットへ渡すまとめ（依頼文）を書いてもらう。書けたら、その答えを渡せる</span>
            </span>
          </MenuItem>
          <div className="menu-separator" role="separator" />
          <div className="menu-label">最後の答えの渡し方（今回だけ）</div>
          {HANDOFF_VIAS.map((via) => (
            <MenuItem key={via} className="send-target" disabled={none} onSelect={() => run(via, after)}>
              <span className="send-target-text">
                <span>{viaLabel(via)}</span>
                <span className="send-target-hint">
                  {VIA_HINTS[via]}
                  {after !== "keep" && `。渡したら${HANDOFF_AFTER_LABELS[handoffAfterFor(after, via)]}`}
                </span>
              </span>
            </MenuItem>
          ))}
          <div className="menu-separator" role="separator" />
          <div className="menu-label">渡したあとの子チャット（今回だけ）</div>
          {HANDOFF_AFTERS.map((value) => (
            <MenuItem
              key={value}
              role="menuitemradio"
              checked={after === value}
              keepOpen
              title={value === "delete" ? "削除は今すぐ送る・送信待ちのときだけ（入力欄に入れるときはアーカイブ）。孫チャットも一緒に消えます" : undefined}
              onSelect={() => setAfter(value)}
            >
              <span className="project-switch-item">{HANDOFF_AFTER_LABELS[value]}</span>
              {after === value && <Check size={14} aria-hidden />}
            </MenuItem>
          ))}
        </PopupMenu>
      )}
    </span>
  );
}

/**
 * いちばん新しい答えを渡すボタン（子チャットの上の帯）: 渡す作業は、コアが作るカード用の要約のいちばん新しい返答（子チャットの記録を読み直さない）。
 * 渡したあとに新しい答えがあれば「新しい答えを渡す」
 */
export function LatestHandBackButton({ chat, className }: { chat: Chat; className?: string }) {
  const card = useChildCard(chat.parent_chat_id, chat.id);
  return <HandBackButton chat={chat} turnEventId={card?.reply?.turn_event_id ?? null} look="primary" label={card && hasFreshReply(card) ? FRESH_LABEL : HAND_BACK_LABEL} className={className} />;
}
