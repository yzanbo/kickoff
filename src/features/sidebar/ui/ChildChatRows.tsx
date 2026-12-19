import "./ChildChatRows.css";
import { MessagesSquare } from "lucide-react";
import { stateCountsText, summarizeStates } from "@shared/chat/stateLooks";
import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { useChatStates, descendantStates, StatusSlot } from "@/features/chat/ui";
import { cx } from "@/foundation/ui/lib/cx";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { ArchivedFold } from "@/foundation/ui/kit/ArchivedFold";
import { Chevron } from "@/foundation/ui/kit/Chevron";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { inStateOrder } from "@shared/chat/stateOrder";
import { childFold, type ChildRows } from "./childRowsModel";
import type { RowEntry } from "./rowTableModel";

/** 開閉の行に数を出す、子孫の状態（印を出す順は全体の並び: 作業中 → 回答待ち → 未読 → 失敗。既読は数えず、どれも 0 なら出さない） */
const CHILD_STATE_MARKS = inStateOrder(["running", "needs_input", "unread", "failed"]);

/**
 * サイドバーの親のチャットの下の子チャット（フォルダと同じく開閉する。初めは閉じる）。開閉の行に子の数と、子孫（孫・ひ孫も）の様子を、行の先頭と同じ状態の印と数で出す
 * （作業中 → 回答待ち → 未読 → 失敗の順。閉じていても、子チャットが動いている・答えを待っているのが分かるように）。
 * 開くと子の行を 1 階層字下げして並べ、子の行の下にも同じ形で孫・ひ孫を並べる（字下げは CSS で 3 階層まで）。
 * アーカイブ済みの子の分かれ方（いちばん下の閉じたまとまり「アーカイブ済み n」・すべてアーカイブ済みなら薄い「アーカイブ済みの子チャット n」）は
 * 行の表（childRowsModel）が決め、ここは描くだけ（数と点はアーカイブしていない子だけ。分けないときは数える）。
 * 子のない行（rows が null）にも置いて開閉を読む: 「すべて閉じる・開く」は子のない行の開閉もそろえる（あとで子ができたとき、そろえた開閉で出るように。
 * まとまりの見出しの BucketTree と同じ）
 */
export function ChildChatRows({
  parentId,
  rows,
  childrenOf,
  renderRow,
}: {
  parentId: number;
  /** 子の行（null = 子がない。何も描かない） */
  rows: ChildRows<RowEntry> | null;
  /** 親の ID → 子チャット（子孫の様子を数える） */
  childrenOf: ReadonlyMap<number, readonly Chat[]>;
  renderRow: (row: RowEntry) => ReactNode;
}) {
  const rule = rows?.open ?? childFold(parentId);
  const fold = useFold("sidebar", rule.key, { defaultOpen: rule.defaultOpen });
  const { stateOf } = useChatStates();
  if (!rows) return null;
  const { onlyArchived, archived } = rows;
  // 子孫の状態ごとの数。閉じていても印で知らせる
  const { counts } = summarizeStates(descendantStates(parentId, (id) => childrenOf.get(id), stateOf, { withArchived: rows.countArchived }));
  const marks = CHILD_STATE_MARKS.filter((state) => counts[state] > 0);
  const summary = stateCountsText(counts, CHILD_STATE_MARKS);
  return (
    <div className="chat-children">
      <button type="button" className={cx("chat-children-toggle", onlyArchived && "archived")} aria-expanded={fold.open} onClick={fold.toggle}>
        <MessagesSquare size={12} aria-hidden />
        <span>{onlyArchived ? "アーカイブ済みの子チャット" : "子チャット"}</span>
        <span className="chat-children-count">{rows.rows.length}</span>
        {marks.length > 0 && (
          <span className="chat-children-states" title={`子チャットの様子: ${summary}`} aria-label={`子チャットの様子: ${summary}`} role="img">
            {marks.map((state) => (
              <span key={state} className="chat-children-state">
                <StatusSlot state={state} />
                {counts[state]}
              </span>
            ))}
          </span>
        )}
        <Chevron open={fold.open} />
      </button>
      <Collapse open={fold.open}>
        <ul className="chat-rows chat-child-rows">{rows.rows.map((row) => renderRow(row))}</ul>
        <ArchivedFold place="sidebar" foldKey={archived.open.key} count={archived.rows.length} indent className="chat-children-archived">
          <ul className="chat-rows chat-child-rows archived-rows">{archived.rows.map((row) => renderRow(row))}</ul>
        </ArchivedFold>
      </Collapse>
    </div>
  );
}
