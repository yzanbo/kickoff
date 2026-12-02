import "./ChildInlineView.css";
import { useState } from "react";
import type { ChatDetail } from "@shared/chat/detail";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import { Markdown } from "@/foundation/ui/markdown/Markdown";
import { useQuery } from "@/foundation/ui/query/useQuery";
import { chatsApi, toolText } from "@/features/chat/ui";
import { inlineRowsOf, type InlineRow } from "./inlineRows";

/** 1 回に読む記録の数（開いたときは終わりのほうだけ。さかのぼるたびに同じ数を足す） */
const INLINE_PAGE = 80;

const END_LABELS = { completed: "作業の終わり", failed: "失敗しました", cancelled: "中断しました" } as const;

/**
 * 子チャットのカードの中で開く会話（読むだけ）。高さを決めた窓に、終わりのほうのやりとり（発言・返答・ツールのまとまり・作業の終わり）を出し、
 * 窓の中で前へさかのぼれる。入力欄・承認は置かない（答える・送るのは右の欄か別ウィンドウで。親の入力・承認とぶつけない）。
 * 子チャットの画面の店は使わず、その場で終わりのほうだけを読む（閉じたら描かない = カードが外す）。stamp（要約の最後に動いた時刻）が変わったら読み直す
 */
export function ChildInlineView({ chat, stamp }: { chat: Chat; stamp: string | null }) {
  const [limit, setLimit] = useState(INLINE_PAGE);
  const { data, error } = useQuery<ChatDetail>(["childInline", chat.id, limit], () => chatsApi.chatDetail(chat.id, { limit }), { deps: [stamp, chat.status], keepPrevious: true });
  if (!data) return <div className="child-inline muted">{error ? `読めませんでした: ${error.message}` : "読み込み中…"}</div>;
  const rows = inlineRowsOf(data.events);
  return (
    // 新しいやりとりを下に置き、開いたときは終わりを見せる（column-reverse の箱は、いちばん下から始まる）
    <div className="child-inline" tabIndex={-1}>
      <div className="child-inline-rows">
        {data.has_earlier && (
          <button type="button" className="link-button child-inline-earlier" onClick={() => setLimit(limit + INLINE_PAGE)}>
            前のやりとりを読む
          </button>
        )}
        {rows.length === 0 && <div className="muted">まだやりとりがありません</div>}
        {rows.map((row) => (
          <InlineRowView key={row.key} row={row} />
        ))}
      </div>
    </div>
  );
}

function InlineRowView({ row }: { row: InlineRow }) {
  if (row.kind === "user") return <div className="child-inline-user">{row.text}</div>;
  if (row.kind === "reply") {
    return (
      <div className="child-inline-reply">
        <Markdown>{row.text}</Markdown>
      </div>
    );
  }
  if (row.kind === "tools") {
    return (
      <div className="child-inline-tools">
        {row.count > 1 ? `ツール ${row.count} 回 · ` : ""}
        {toolText().describeTool(row.last.name, row.last.input)}
      </div>
    );
  }
  if (row.kind === "end") return <div className={cx("child-inline-end", row.status === "failed" && "failed")}>{END_LABELS[row.status]}</div>;
  return <div className={cx("child-inline-note", row.failed && "failed")}>{row.text}</div>;
}
