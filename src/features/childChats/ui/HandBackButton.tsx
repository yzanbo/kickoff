import "./HandBackButton.css";
import { Check, ChevronDown, Inbox } from "lucide-react";
import { HANDOFF_VIAS } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import { HANDOFF_AFTER_LABELS, HANDOFF_AFTERS, handoffAfterFor } from "@shared/chat/handoff";
import { cx } from "@/foundation/ui/lib/cx";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { tipProps } from "@/foundation/ui/kit/HoverTip";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useChildCard } from "./cards/childCards";
import { HAND_BACK_VIA_TEXTS } from "./handBack";
import { HAND_BACK_LABEL, handBackLabelOf, useHandBack } from "./useHandBack";

/**
 * 「親チャットに渡す ▾」（子チャットのカード・作業の終わりの行・子チャットの系譜の行で同じボタン）: 子チャットの作業の最後の返答を、そのまま直接の親チャットに渡す。
 * 押すと設定の渡し方（storage.settings.handBackVia。初めは入力欄に入れる = 書き足せて、取り返しがつく）と渡したあと（handBackAfter）で渡し、
 * ▾ で「渡すもの」「渡し方」「渡したあと」を今回だけ選ぶ（渡すもの・渡したあとを先に選び、渡し方を押すと渡す）。
 * 渡すものが「まとめを書いてもらって渡す」なら、渡し方を押すと子チャットの AI にまとめを頼み、書けたらその渡し方で自動で渡す（requestHandoff。
 * 子チャットが作業中のときは選べない）。turnEventId: 渡す作業の終わりの記録（null = 渡せる答えがまだない。まとめを頼むことだけできる）。
 * look: primary = 文字の主ボタン / icon = アイコンだけ（作業の終わりの行の、ふつうの作業）
 */
export function HandBackButton({ chat, turnEventId, look, label = HAND_BACK_LABEL, className }: { chat: Chat; turnEventId: number | null; look: "primary" | "icon"; label?: string; className?: string }) {
  const h = useHandBack(chat, turnEventId);
  const { menu, what, summary, after, shownAfter } = h;
  const primary = look === "primary";
  const scope = `${chat.id}-${turnEventId ?? "none"}`;
  return (
    <span className={cx("handoff-split", primary && "prominent", className)} data-hand-back={scope}>
      {primary ? (
        <button type="button" className="btn btn-primary handoff-main" data-size="sm" {...tipProps(h.tip)} disabled={h.none || h.pending} onClick={h.pressMain}>
          <Inbox size={13} aria-hidden />
          <span className="handoff-main-text">{label}</span>
        </button>
      ) : (
        <IconButton size="sm" icon={Inbox} label={label} title={h.tip} iconSize={13} type="button" className="turn-action handoff-main" disabled={h.none || h.pending} onClick={h.pressMain} />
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
        onClick={h.toggleMenu}
      />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="親チャットへの渡し方" ignore={`.handoff-split[data-hand-back="${scope}"] .handoff-more`} onClose={menu.close}>
          <div className="menu-label">渡すもの（今回だけ）</div>
          <MenuItem role="menuitemradio" checked={what === "reply"} keepOpen onSelect={() => h.setWhat("reply")}>
            <span className="project-switch-item">最後の答え</span>
            {what === "reply" && <Check size={14} aria-hidden />}
          </MenuItem>
          <MenuItem
            role="menuitemradio"
            checked={what === "summary"}
            keepOpen
            disabled={h.busy}
            title={h.busy ? "子チャットが作業中のときは頼めません（終わってから）" : "この子チャットの AI に、親チャットへ渡すまとめ（依頼文）を書いてもらい、書けたら下の渡し方で渡す"}
            onSelect={() => h.setWhat("summary")}
          >
            <span className="project-switch-item">まとめを書いてもらって渡す</span>
            {what === "summary" && <Check size={14} aria-hidden />}
          </MenuItem>
          <div className="menu-separator" role="separator" />
          <div className="menu-label">渡し方（押すと{summary ? "頼む" : "渡す"}）</div>
          {HANDOFF_VIAS.map((via) => (
            <MenuItem key={via} className="send-target" disabled={summary ? h.busy : h.none} onSelect={() => h.pick(via)}>
              <span className="send-target-text">
                <span>{h.viaLabel(via)}</span>
                <span className="send-target-hint">
                  {HAND_BACK_VIA_TEXTS[via][summary ? "summary" : "reply"]}
                  {!summary && after !== "keep" && `。渡したら${HANDOFF_AFTER_LABELS[handoffAfterFor(after, via)]}`}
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
              checked={shownAfter === value}
              keepOpen
              // まとめは、書けてから自動で渡すので、そのあとの片付けは聞けない（確かめのダイアログを、あとから急に出さない）
              disabled={summary}
              title={summary ? "まとめを渡したあとは、そのまま残します（片付けは、渡ってから）" : value === "delete" ? "削除は今すぐ送る・送信待ちのときだけ（入力欄に入れるときはアーカイブ）。孫チャットも一緒に消えます" : undefined}
              onSelect={() => h.setAfter(value)}
            >
              <span className="project-switch-item">{HANDOFF_AFTER_LABELS[value]}</span>
              {shownAfter === value && <Check size={14} aria-hidden />}
            </MenuItem>
          ))}
        </PopupMenu>
      )}
    </span>
  );
}

/**
 * いちばん新しい答えを渡すボタン（子チャットの系譜の行）: 渡す作業は、コアが作るカード用の要約のいちばん新しい返答（子チャットの記録を読み直さない）。
 * 渡したあとに新しい答えがあれば「新しい答えを渡す」
 */
export function LatestHandBackButton({ chat, className }: { chat: Chat; className?: string }) {
  const card = useChildCard(chat.parent_chat_id, chat.id);
  return <HandBackButton chat={chat} turnEventId={card?.reply?.turn_event_id ?? null} look="primary" label={handBackLabelOf(card)} className={className} />;
}
