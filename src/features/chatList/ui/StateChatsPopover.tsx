import "./StateChatsPopover.css";
import type { RefObject } from "react";
import { nearestProgress, type ChatTaskProgress } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import { URGENCY_ORDER } from "@shared/chatList/urgency";
import { cx } from "@/foundation/ui/lib/cx";
import { relativeTime } from "@/foundation/ui/lib/time";
import { COLUMN_LOOKS, type StateTone } from "@shared/chat/stateLooks";
import { Popover } from "@/foundation/ui/kit/Popover";
import { ROW_PROGRESS_HOST } from "@/foundation/ui/kit/RowProgress";
import { ChatLabel, ChatProgress, ChatStateMark } from "@/features/chat/ui";
import { type ApprovalIndex } from "@shared/chat/stateCounts";
import { bucketChats, type BucketHead, type ChatBucket } from "./buckets";
import { BucketChip } from "./StateChip";
import { ChildDepthMark } from "@/features/childChats/ui";

/** 状態のまとまりの色（カンバンの列と同じ。いちばん下の「アーカイブ済み」は控えめな灰。ボードの列とグループの小見出しでも使う） */
export const bucketTone = (bucket: Pick<BucketHead, "column">): StateTone => (bucket.column ? COLUMN_LOOKS[bucket.column].tone : "read");

/**
 * チャットを状態ごとに分ける（bucketChats。チャットのないまとまりは出さない。中は最後に動いた順）。数え方はカンバンの列と同じ。
 * 既読と、いちばん下にアーカイブ済みも並べ、渡したチャットをすべて出す（右のパネルのタブのまとまりのチップ。そのまとまりのチャットの一覧）
 */
export function chatsByState(chats: readonly Chat[], pending: ApprovalIndex): ChatBucket[] {
  return bucketChats(chats, { pending, by: "status", columns: URGENCY_ORDER, archived: "tail" });
}

/**
 * タブのまとまりのチャットの一覧（状態ごとの見出しの下に、それぞれのチャット）。右のパネルのタブのまとまりの名前のチップから開く。行を押すと onOpen。
 * 行の左には、サイドバーの行と同じ状態の印（StatusSlot。作業中は回るリング、作業中のまま未読があれば緑の点を重ねる）を出す。
 * 子チャットは名前の前に「子」「孫」「ひ孫」のバッジ（ChildDepthMark）を出す（親の中でなく 1 行で並ぶので、子チャットだと分かるように）。
 * 開いた要素（anchor）の下に、左端をそろえて出す
 */
export function StateChatsPopover({
  title,
  anchor,
  sections,
  emptyText,
  onOpen,
  onClose,
  className,
}: {
  title: string;
  /** 開いた要素（タブのまとまりのチップ） */
  anchor: RefObject<HTMLElement | null>;
  sections: ChatBucket[];
  /** チャットがないときの文 */
  emptyText: string;
  /** 行を押したとき（一覧は閉じてから呼ぶ） */
  onOpen: (chat: Chat) => void;
  onClose: () => void;
  className?: string;
}) {
  const open = (chat: Chat) => {
    onClose();
    onOpen(chat);
  };
  const progress = nearestProgress(sections.flatMap((s) => s.chats));
  return (
    <Popover anchor={anchor} gap={6} title={title} label={title} className={cx("state-chats-popover", className)} onClose={onClose}>
      {sections.length === 0 && <p className="state-chats-empty muted">{emptyText}</p>}
      {sections.map((section) => (
        <StateSection key={section.key} section={section} progress={progress} onOpen={open} />
      ))}
    </Popover>
  );
}

/** 状態の見出しのバッジと、そのチャットの行（progress = 行の背景に塗る進み。チャットの ID ごと） */
function StateSection({ section, progress, onOpen }: { section: ChatBucket; progress: ReadonlyMap<number, ChatTaskProgress>; onOpen: (chat: Chat) => void }) {
  return (
    <section className="state-chats-section">
      <h3 className="state-chats-head">
        <BucketChip bucket={section} tone={bucketTone(section)} count={section.chats.length} chats={section.chats} />
      </h3>
      {section.chats.map((chat) => (
        <StateChatRow key={chat.id} chat={chat} progress={progress.get(chat.id) ?? null} onOpen={onOpen} />
      ))}
    </section>
  );
}

function StateChatRow({ chat, progress, onOpen }: { chat: Chat; progress: ChatTaskProgress | null; onOpen: (chat: Chat) => void }) {
  return (
    <button type="button" className={cx("state-chats-row", progress && ROW_PROGRESS_HOST)} onClick={() => onOpen(chat)}>
      {/* サイドバーの行と同じ状態の印（見出しのバッジの印の真下。見出しの状態と同じでも、行ごとにひと目で分かるように） */}
      <ChatStateMark chat={chat} />
      {/* 子チャット・孫チャットは、名前の前に深さのバッジ（サイドバーの絞り込みの行・⌘⇧A と同じ。乗せると親の名前） */}
      {chat.parent_chat_id !== null && <ChildDepthMark chat={chat} />}
      <span className="state-chats-title">
        <ChatLabel chat={chat} />
      </span>
      <span className="state-chats-time muted">{relativeTime(chat.active_at, { style: "short" })}</span>
      <ChatProgress progress={progress} />
    </button>
  );
}
