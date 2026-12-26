// 一覧の上の要対応の行の表（純粋）: 要対応の見出し（inboxOrder の inboxBuckets）ごとの出し方と行。置き場は inbox で、行は落とし先にならず、子を描かない
import { nearestProgress } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { ChatBucket } from "@/features/chatList/ui";
import { ALWAYS_OPEN, foldRule, type FoldRule } from "@/foundation/ui/hooks/foldRule";
import { rowKeyOf } from "./rowKeyModel";
import { inboxBucketView } from "./bucketViewModel";
import { NO_ROWS, type RowBucket, type RowEntry, type RowTable } from "./rowTableModel";

/** 一覧の上にまとめるときの「要対応 n 件」の見出しの開閉（初めは開く） */
export const INBOX_TOP_FOLD = foldRule("waiting:top", true);

export interface InboxTable extends RowTable {
  /** 一覧の上にまとめるときは「要対応 n 件」の見出しで開閉する。「要対応だけ × 状態順」で一覧の代わりに出すときは見出しを出さず、いつも開く */
  fold: FoldRule;
  /** 要対応のチャットの数 */
  total: number;
}

/**
 * 要対応の行の表（variant: top = 一覧の上にまとめる / list = 一覧の代わりに要対応だけを並べる）。状態順はプロジェクトをまたぐので、
 * 行にどのプロジェクトかの印を添える（projectOf。プロジェクト別は見出しで分かるので null）。子チャットも親の外に 1 行で並ぶので、子だと分かるバッジを付ける
 */
export function inboxRowTable(buckets: readonly ChatBucket<PlacedDraft>[], variant: "top" | "list", projectOf: ((chat: Chat) => Project | null) | null): InboxTable {
  const progress = nearestProgress(buckets.flatMap((b) => b.chats));
  const entry = (chat: Chat): RowEntry => ({
    key: rowKeyOf("inbox", chat.id),
    chat,
    hide: null,
    drop: null,
    childMark: chat.parent_chat_id !== null,
    project: projectOf?.(chat) ?? null,
    progress: progress.get(chat.id) ?? null,
    draftsAfter: [],
    children: null,
  });
  const rowBuckets = buckets.map(
    (b): RowBucket => ({ key: b.key, bucket: b, view: inboxBucketView(b), drafts: b.drafts, rows: b.chats.length === 0 ? NO_ROWS : b.chats.map(entry), sections: null, pinned: null, archived: null, count: b.chats.length }),
  );
  return { buckets: rowBuckets, forceOpen: false, fold: variant === "top" ? INBOX_TOP_FOLD : ALWAYS_OPEN, total: buckets.reduce((n, b) => n + b.chats.length, 0) };
}
