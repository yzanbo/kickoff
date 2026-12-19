// 行・見出しの見た目は土台のパレットの型（.palette-item・.palette-project-head）。見出しの組の下の一覧は PaletteDialog を使わないので、型の CSS を自分で読む
import "@/foundation/ui/kit/floating/PaletteDialog.css";
import "./ActiveChatsList.css";
import type { ReactNode } from "react";
import { MailOpen } from "lucide-react";
import { bulkSeenLabel, bulkSeenNote } from "@/features/chat/ui";
import type { ChatBucket } from "@/features/chatList/ui/buckets";
import { ActiveChatSections, type ActiveChatSectionsLook } from "./ActiveChatSections";
import type { ActiveChatsListState } from "./useActiveChatsList";

/**
 * 状態ごとの一覧（作業中・回答待ち・未読・失敗のチャット。部品は 1 つで、置き方は ⌘⇧A の真ん中のパレット）。
 * 描くのは、まとまり（ActiveChatSections）と、未読だけを選んでいるときの下の「N 件を既読にする」のボタン。
 * 2 つを frame に渡し、置き方の枠に入れてもらう（⌘⇧A は PaletteDialog の listbox の中と footer）。
 * まとまり・状態の絞り込み・空の文・↑↓ の並びは置き方が持つ。
 * 一覧のクラス active-chats-list は置き方が付ける（⌘⇧A は PaletteDialog の className = dialog の要素）ので、このクラスそのものには規則を書かない
 */
export function ActiveChatsList({
  list,
  sections,
  look,
  frame,
}: {
  list: ActiveChatsListState;
  sections: readonly ChatBucket[];
  look: ActiveChatSectionsLook;
  frame: (parts: { body: ReactNode; footer: ReactNode }) => ReactNode;
}) {
  const plan = list.seenPlan;
  const note = plan && bulkSeenNote(plan);
  const footer = plan && plan.targets.length > 0 && (
    <div className="bar active-chats-seen">
      <button type="button" className="btn" data-size="sm" onClick={list.markSeen}>
        <MailOpen size={14} aria-hidden /> {bulkSeenLabel(plan)}
      </button>
      {note && <span className="small muted">{note}</span>}
    </div>
  );
  return frame({ body: <ActiveChatSections sections={sections} list={list} look={look} />, footer });
}
