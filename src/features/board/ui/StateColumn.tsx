import type { ReactNode } from "react";
import type { Chat } from "@shared/chat/types";
import { DRAFT_LOOK } from "@shared/chat/stateLooks";
import { ArchiveAllButton } from "./ArchiveAllButton";
import { ArchivedFold } from "@/foundation/ui/kit/ArchivedFold";
import { ToneChip } from "@/foundation/ui/kit/ToneChip";
import { TaskPhaseTone } from "@/features/chat/ui";
import { ArchivableItems, BucketChip, ColumnBody, type ChatBucket, bucketTone } from "@/features/chatList/ui";
import { ColumnHead } from "./ColumnHead";
import { DraftCards } from "./DraftCards";
import { RowBudgetScope, useRowBudgets } from "@/foundation/ui/hooks/useProgressiveRows";
import { ProgressiveItems } from "@/foundation/ui/kit/ProgressiveRows";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BoardPart, ListArchived, StateColumnModel } from "./boardModel";

/** カード（ボード）・行（リスト）の描き方 */
type RenderChat = (chat: Chat) => ReactNode;

/**
 * 列の見出しのバッジ: タスクの状態の列は大グループの名前と色（TaskPhaseTone）、状態の列は列の色とサイドバーの行と同じ状態の印
 * （chats は印に作業中のまま未読の点を重ねるかに使う、アーカイブしていないもの）
 */
function columnChip(column: ChatBucket<PlacedDraft>, count: number, chats: readonly Chat[] = []): ReactNode {
  if (column.kind === "taskPhase") return <TaskPhaseTone phase={column.taskPhase ?? null} count={count} />;
  return <BucketChip bucket={column} tone={bucketTone(column)} count={count} chats={chats} />;
}

/**
 * 状態の列 1 本（作業中・回答待ち・未読・既読・失敗。タスクの状態の列なら 仕様・設計・実装・レビュー・完了確認・完了・取消・タスクなし。カンバン・レーンで共通）。
 * 描くのはモデルの列（boardModel.ts）: 見出しの件数はアーカイブしていないものと列の頭の下書き（タスクの状態の列だけ。送るとつなぐタスクの大グループの列に出る）、
 * アーカイブ済みは列のいちばん下の閉じたまとまり（サイドバーと同じ。リストでは最後の ArchivedListSection にまとめるので null）。
 * 既読の列には、すべてアーカイブするボタン。見出しの右クリックで、列に並ぶチャットをまとめて既読にする。list のときはリストのまとまり（カードの囲いなし）
 */
export function StateColumn({
  column,
  foldPlace,
  render,
  list = false,
  showDraftProject = false,
}: {
  column: StateColumnModel<PlacedDraft>;
  /** アーカイブ済みのまとまりの開閉を覚える場所（ボード。列は列のまとまりのキーで分ける） */
  foldPlace: string;
  render: RenderChat;
  list?: boolean;
  /** 下書きにプロジェクトのバッジを付けるか（全プロジェクトのボード） */
  showDraftProject?: boolean;
}) {
  const { bucket, active, drafts, archived } = column;
  return (
    <section className={list ? "list-group" : "board-column"}>
      <ColumnHead
        chip={columnChip(bucket, active.length + drafts.length, active)}
        action={bucket.column === "read" ? <ArchiveAllButton chats={active} /> : undefined}
        chats={[...active, ...(archived?.items ?? [])]}
      />
      <ColumnBody list={list}>
        <ArchivableItems
          active={active}
          archived={archived}
          render={render}
          lead={<DraftCards drafts={drafts} showProject={showDraftProject} />}
          empty={drafts.length === 0 && <p className="empty-note column-empty">なし</p>}
          foldPlace={foldPlace}
        />
      </ColumnBody>
    </section>
  );
}

/**
 * いちばん左の「下書き」の列（まだ送っていない新しいチャット。AI はまだ何もしていない）。
 * 新しいチャットは見出しの「新規」から始めるので、列に＋は置かない。showProject: 下書きにプロジェクトのバッジを付ける（全プロジェクトのボード）
 */
function DraftColumn({ drafts, list = false, showProject = false }: { drafts: readonly PlacedDraft[]; list?: boolean; showProject?: boolean }) {
  return (
    <section className={list ? "list-group" : "board-column"}>
      <ColumnHead chip={<ToneChip state={DRAFT_LOOK.tone} dot label={DRAFT_LOOK.label} count={drafts.length} />} />
      <ColumnBody list={list}>
        <DraftCards drafts={drafts} showProject={showProject} />
        {drafts.length === 0 && <p className="empty-note column-empty">なし</p>}
      </ColumnBody>
    </section>
  );
}

/**
 * ボードの列: いちばん左に下書き（モデルの draftColumn。タスクの状態の列では null で、下書きは送ると入る列の頭）、続けて状態の列（ボードとレーンの中で共通）。
 * アーカイブ済みのまとまりの開閉は、foldPlace（ボード）と列のキーで覚える。showDraftProject: 下書きにプロジェクトのバッジを付ける（全プロジェクトのボード）
 */
export function StateColumns({
  part,
  showDraftProject,
  foldPlace,
  render,
}: {
  part: Extract<BoardPart<PlacedDraft>, { kind: "columns" }>;
  showDraftProject?: boolean;
  foldPlace: string;
  render: RenderChat;
}) {
  return (
    <>
      {part.draftColumn !== null && <DraftColumn drafts={part.draftColumn} showProject={showDraftProject} />}
      {part.columns.map((c) => (
        <StateColumn key={c.bucket.key} column={c} foldPlace={foldPlace} render={render} showDraftProject={showDraftProject} />
      ))}
    </>
  );
}

/**
 * リスト表示のまとまり: 下書き → 状態ごと → いちばん下にアーカイブ済み（中を状態ごとに分ける。タスクの状態では、下書きは送ると入るまとまりの頭）。レーンに分けるときはレーンごと。
 * いちばん下のアーカイブ済みの開閉は、モデルのキー（ボードの中で、レーンごと）で覚える
 */
export function ListSections({
  part,
  showDraftProject,
  foldPlace,
  render,
}: {
  part: Extract<BoardPart<PlacedDraft>, { kind: "list" }>;
  /** 下書きにプロジェクトのバッジを付ける（全プロジェクトのボード） */
  showDraftProject?: boolean;
  foldPlace: string;
  render: RenderChat;
}) {
  // 最初に描く行の上限（hooks/useProgressiveRows.ts）を、縦に並ぶまとまりの上から順に配る
  const budgets = useRowBudgets(part.columns.map((c) => c.active.length));
  return (
    <>
      {part.draftColumn !== null && <DraftColumn drafts={part.draftColumn} list showProject={showDraftProject} />}
      {part.columns.map((c, i) => (
        <RowBudgetScope key={c.bucket.key} value={budgets[i]}>
          <StateColumn column={c} foldPlace={foldPlace} render={render} list showDraftProject={showDraftProject} />
        </RowBudgetScope>
      ))}
      <ArchivedListSection archived={part.archived} foldPlace={foldPlace} render={render} />
    </>
  );
}

/**
 * リスト表示のいちばん下の「アーカイブ済み」（初めは閉じていて、押すと開く）。中は、アーカイブしていないものと同じく
 * 状態ごと（作業中・回答待ち・未読・既読・失敗、タスクの状態の列なら大グループごと）に分けて並べる。下書きはアーカイブできないので分けない
 */
function ArchivedListSection({ archived, foldPlace, render }: { archived: ListArchived<PlacedDraft>; foldPlace: string; render: RenderChat }) {
  if (archived.count === 0) return null;
  return (
    <section className="list-group archived-list">
      <ArchivedFold place={foldPlace} foldKey={archived.open.key} count={archived.count} bodyClassName="archived-fold">
        {archived.columns.map(({ bucket, chats }) => (
          <div key={bucket.key} className="archived-list-state">
            <ColumnHead chip={columnChip(bucket, chats.length)} chats={chats} />
            {chats.length === 0 ? <p className="empty-note column-empty">なし</p> : <ProgressiveItems items={chats} render={render} />}
          </div>
        ))}
      </ArchivedFold>
    </section>
  );
}
