import { Archive, ArchiveRestore, MoreHorizontal, Trash2 } from "lucide-react";
import { RETRY_PROMPT } from "@shared/chat/prompts";
import type { AgentState, Chat } from "@shared/chat/types";
import { hasFreshReply, type ChildCard } from "@shared/childChats/cards";
import type { CardAction } from "@shared/childChats/cardModel";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { MenuItem, PopupMenu } from "@/foundation/ui/kit/PopupMenu";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { confirmArchiveChats, confirmDeleteChats, openChat, turnsApi, useActionButton, usePlaceCaps } from "@/features/chat/ui";
import { answerChild } from "@/features/childChats/ui/answerChild";
import { handOffTurn } from "@/features/childChats/ui/handBack";

/**
 * 子チャットのカードの操作。状態ごとに「いまやること」を 1 つだけ目立たせ（回答待ち = 答える / 失敗 = 再開 / まだ渡していない答えがある = 親チャットに渡す）、
 * ほかは小さく並べる（右の欄で開く・別ウィンドウ・⋯ = アーカイブ・削除）。答える・送るのは子チャットの中（カードからは送らない）。
 * 親チャットに渡すは、その作業の最後の返答を親の入力欄に入れる（書き足せて、取り返しがつく）
 */
export function ChildCardActions({ chat, state, action, card, onFold }: { chat: Chat; state: AgentState; action: CardAction | null; card: ChildCard | null; onFold?: () => void }) {
  const press = useActionButton();
  const menu = useContextMenu({ align: "end" });
  const { canWindow } = usePlaceCaps();
  const archived = Boolean(chat.archived_at);
  const reply = card?.reply ?? null;
  return (
    <div className="child-card-actions">
      {action === "answer" && (
        <button type="button" className="btn btn-primary" data-size="sm" data-tip="右の欄に子チャットを開いて答える" onClick={() => answerChild(chat)}>
          答える
        </button>
      )}
      {action === "resume" && (
        <button
          type="button"
          className="btn btn-primary"
          data-size="sm"
          data-tip="止まったところから続けるよう、子チャットに送る"
          disabled={press.pending("resume")}
          onClick={() => press.press("resume", () => turnsApi.sendMessage(chat.id, { text: RETRY_PROMPT, options: {}, attachments: [] }), "再開できませんでした")}
        >
          再開
        </button>
      )}
      {action === "hand" && reply && (
        <button
          type="button"
          className="btn btn-primary"
          data-size="sm"
          data-tip="この子チャットの最後の答えを、親チャットの入力欄に入れる（送るのは自分で）"
          disabled={press.pending("hand")}
          onClick={() => press.press("hand", () => handOffTurn(chat, reply.turn_event_id, "composer"), "親チャットに渡せませんでした")}
        >
          {card && hasFreshReply(card) ? "新しい答えを渡す" : "親チャットに渡す"}
        </button>
      )}
      <button type="button" className="link-button" onClick={() => openChat(chat, "side")}>
        右の欄で開く
      </button>
      {canWindow && (
        <button type="button" className="link-button" onClick={() => openChat(chat, "window")}>
          別ウィンドウ
        </button>
      )}
      {onFold && (
        <button type="button" className="link-button" onClick={onFold}>
          たたむ
        </button>
      )}
      <IconButton size="xs" icon={MoreHorizontal} label="この子チャットのほかの操作" className="child-card-menu" aria-haspopup="menu" aria-expanded={menu.isOpen} onClick={menu.toggle} />
      {menu.menu && (
        <PopupMenu at={menu.menu.at} label="子チャットの操作" ignore={`[data-child-chat="${chat.id}"] .child-card-menu`} onClose={menu.close}>
          {/* アーカイブ・削除はチャットと同じ（確かめてから。その子チャットの子も一緒に。作業中はできない） */}
          <MenuItem disabled={state === "running"} onSelect={() => void confirmArchiveChats(chat)}>
            {archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
            {archived ? "アーカイブから戻す" : "アーカイブ"}
          </MenuItem>
          <MenuItem disabled={state === "running"} onSelect={() => void confirmDeleteChats(chat)}>
            <Trash2 size={14} aria-hidden />
            削除
          </MenuItem>
        </PopupMenu>
      )}
    </div>
  );
}
