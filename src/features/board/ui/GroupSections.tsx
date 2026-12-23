import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { cx } from "@/foundation/ui/lib/cx";
import type { NewChatPlace } from "@/features/chat/ui";
import { ArchivableItems, bucketMembers, ColumnBody, bucketTone, BucketChip } from "@/features/chatList/ui";
import { UNGROUPED_SORT_ID } from "@/features/groups/ui";
import { DraftCards } from "./DraftCards";
import { GroupColumnHead } from "./GroupColumnHead";
import type { GroupBoardState } from "./useGroupBoard";
import { RowBudgetScope, useRowBudgets } from "@/foundation/ui/hooks/useProgressiveRows";
import { ProgressiveItems } from "@/foundation/ui/kit/ProgressiveRows";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BoardPart, GroupColumnModel } from "./boardModel";

/**
 * グループの列（ボード）・まとまり（リスト）。描くのはモデルのグループの列（boardModel.ts。自分で作ったグループと No Chat Group を、
 * No Chat Group の覚えた位置（覚えていなければ、ボードは先頭・リストはスイムレーンと同じくいちばん下）に並べたもの。見出しのドラッグで並べ替える）。
 * 列はドロップ先（チャットを移す・グループ・「No Chat Group」を並べ替える）で、サイドバーから来たグループはハイライトする。
 * アーカイブ済みは、グループのいちばん下の閉じたまとまりに分ける（件数はアーカイブしていないものだけ。開閉はボードとリストで共通）。
 * グループ×状態なら、グループの中を状態の小見出しで区切る（モデルの parts）
 */
export function GroupSections({
  part,
  board,
  onNewChat,
  render,
  foldPlace,
  list = false,
}: {
  part: Extract<BoardPart<PlacedDraft>, { kind: "groups" }>;
  board: GroupBoardState;
  /** グループの列の＋（そのグループで新しいチャットを始める。チャットタブで開く） */
  onNewChat: (target: NewChatPlace) => void;
  /** カード（ボード）・行（リスト）の描き方 */
  render: (chat: Chat) => ReactNode;
  /** アーカイブ済みのまとまりの開閉を覚える場所（ボード） */
  foldPlace: string;
  list?: boolean;
}) {
  const { dropClass, reorder, dropProps } = board;
  const { projectId } = part;
  // 最初に描く行の上限（hooks/useProgressiveRows.ts）: 横に並ぶ列（ボード）はどれにも同じだけ、縦に並ぶまとまり（リスト）は上から順に
  const budgets = useRowBudgets(
    part.columns.map((c) => c.active.length),
    list,
    boardWidth,
  );
  return part.columns.map((column, i) => {
    const { bucket } = column;
    const g = bucket.group ?? null;
    const key = g?.id ?? "none";
    return (
      <RowBudgetScope key={key} value={budgets[i]}>
      <section
        className={cx(
          list ? "list-group" : "board-column",
          dropClass(g?.id ?? null),
          g === null && "ungrouped",
        )}
        data-group-id={g?.id}
        {...reorder.attrsFor(g?.id ?? UNGROUPED_SORT_ID, list ? "y" : "x")}
        {...dropProps(g?.id ?? null)}
      >
        {/* 数は送る前の新しいチャット（下書き。New Chat）も 1 つと数える（サイドバーのグループの見出しと同じ） */}
        <GroupColumnHead group={g} count={column.active.length + bucket.drafts.length} chats={bucketMembers(bucket)} board={board} onNewChat={() => onNewChat(g ? { projectId, group: g.id } : { projectId })} />
        <ColumnBody list={list}>
          <ArchivableItems
            active={column.active}
            archived={column.archived}
            render={render}
            // その列（グループ）で入力中の新しいチャット
            lead={<DraftCards drafts={bucket.drafts} />}
            empty={<p className="empty-note column-empty">{g ? "チャットをここへドラッグ" : "なし"}</p>}
            inner={column.parts ? <StateParts parts={column.parts} render={render} /> : undefined}
            foldPlace={foldPlace}
          />
        </ColumnBody>
      </section>
      </RowBudgetScope>
    );
  });
}

/**
 * グループの中の状態ごとの小分け（小見出しのバッジ ＋ カード・行。モデルの parts は、アーカイブしていないもののある状態だけ。
 * アーカイブ済みはグループのいちばん下の閉じたまとまりのまま）
 */
function StateParts({ parts, render }: { parts: NonNullable<GroupColumnModel<PlacedDraft>["parts"]>; render: (chat: Chat) => ReactNode }) {
  // 最初に描く行の上限を、縦に並ぶ小分けの上から順に配る
  const budgets = useRowBudgets(parts.map((part) => part.chats.length));
  return parts.map(({ bucket, chats }, i) => (
    <RowBudgetScope key={bucket.key} value={budgets[i]}>
      <div className="group-state-part">
        <div className="group-state-head">
          <BucketChip bucket={bucket} tone={bucketTone(bucket)} count={chats.length} chats={chats} />
        </div>
        <ProgressiveItems items={chats} render={render} />
      </div>
    </RowBudgetScope>
  ));
}

/**
 * 横に並ぶ列に使える幅の見込み（描く前なので列の入れ物はまだない。ウィンドウの幅から、先に描いてある左のサイドバー・縦の列の右端までを引く）。
 * 最初の描画で行の上限を配るときだけ読む
 */
function boardWidth(): number {
  const left = document.querySelector(".sidebar")?.getBoundingClientRect().right ?? 0;
  return window.innerWidth - left;
}
