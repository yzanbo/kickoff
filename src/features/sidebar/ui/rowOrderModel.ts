// サイドバーの見えている行の並び（純粋）: 枠と行の表と覚えた開閉から、描く順に並ぶ開いている行を作る（キーの操作は DOM を読まずにこれを使う）。
// 描く部品（ProjectList・WorkspacePage・WaitingInbox・BucketTree・ChildChatRows）と同じ決まり（開閉の isFoldOpen・まとまりの出し方 view）で決め、決め直さない
import { isFoldOpen, type FoldRule } from "@/foundation/ui/hooks/foldRule";
import { stepIndex } from "@/foundation/ui/kit/list/roving";
import type { RowKey } from "./rowKeyModel";
import type { RowBucket, RowEntry, RowTable } from "./rowTableModel";
import type { SidebarFrame } from "./sidebarFrameModel";

/** 行の表の登録先のキー（一覧の上の要対応か、プロジェクトのページ） */
export type RowTableId = "inbox" | `page:${number}`;
export const pageTableId = (projectId: number): RowTableId => `page:${projectId}`;

/** 登録する行の表（fold: 表ぜんたいを包む開閉。ページはプロジェクトの開閉、要対応は「要対応 n 件」の見出し（一覧の代わりはいつも開く）） */
export interface RegisteredRows {
  table: RowTable;
  fold: FoldRule;
}

/** 覚えた開閉を読む（覚えていなければ null。hook が useFold の readFold から作って渡す） */
export type FoldReader = (key: string) => boolean | null;

/** 見えている行 */
export interface VisibleRow {
  key: RowKey;
  chatId: number;
}

/**
 * 見えている行（描く順）。閉じた中・スライドの裏のページ・名前を変えている行（その子と孫は入れる）・ドラッグの間だけ出すまとまり・
 * 中身の代わりに案内を出すまとまりは入れない（下書きと案内は行の表の行でないので入らない）。枠にあって行の表のないページは、行のないページとして飛ばす
 * （順は枠の pageIds で決め、登録した順は使わない）
 */
export function visibleRows(frame: SidebarFrame, tableOf: (id: RowTableId) => RegisteredRows | undefined, foldOf: FoldReader, renaming: RowKey | null): VisibleRow[] {
  const out: VisibleRow[] = [];
  const opens = (rule: FoldRule, forceOpen = false) => isFoldOpen(rule, rule.kind === "fold" ? foldOf(rule.key) : null, forceOpen);
  const row = (entry: RowEntry) => {
    if (entry.key !== renaming) out.push({ key: entry.key, chatId: entry.chat.id });
    // 子の行（ChildChatRows。絞り込みの間も開いて見せない）。アーカイブ済みに分けた子は、その下の閉じたまとまりの中
    const kids = entry.children;
    if (!kids || !opens(kids.open)) return;
    kids.rows.forEach(row);
    if (kids.archived.rows.length > 0 && opens(kids.archived.open)) kids.archived.rows.forEach(row);
  };
  const rows = (b: RowBucket, forceOpen: boolean) => (b.sections ? buckets(b.sections, forceOpen) : b.rows.forEach(row));
  // 中身（BucketTree の BucketBody）: 固定を分けるなら「固定」の小見出しの中 → 残り。そのあと、まとまりのアーカイブ済み
  const body = (b: RowBucket, forceOpen: boolean) => {
    if (!b.view.splitPinned) rows(b, forceOpen);
    else {
      if (b.pinned) body(b.pinned, forceOpen);
      if (b.count > 0 || b.drafts.length > 0) rows(b, forceOpen);
    }
    if (b.archived) buckets([b.archived], forceOpen);
  };
  // まとまり（BucketTree の BucketSection）: 案内を出すときは中身を描かず、見出しも包みもないもの（bare）は開閉によらず中身を描く
  const buckets = (list: readonly RowBucket[], forceOpen: boolean) => {
    for (const b of list) {
      // キーの操作の間はドラッグしていない
      if (b.view.whileDragging) continue;
      const open = opens(b.view.open, forceOpen);
      if ((b.view.empty?.[open ? "open" : "closed"] ?? null) !== null) continue;
      if (b.view.head === "bare" || open) body(b, forceOpen);
    }
  };
  const table = (reg: RegisteredRows | undefined, forceOpen: boolean) => {
    if (reg && (forceOpen || opens(reg.fold))) buckets(reg.table.buckets, reg.table.forceOpen);
  };
  if (frame.inbox !== null) table(tableOf("inbox"), false);
  for (const id of frame.pageIds) {
    if (frame.layout !== "stack" && id !== frame.tablePage) continue;
    table(tableOf(pageTableId(id)), frame.forceOpenProjects);
  }
  return out;
}

/** 範囲に渡す並び（行の順のチャット ID。2 か所に出るチャットは 2 回入る） */
export const rangeOrder = (rows: readonly VisibleRow[]): number[] => rows.map((r) => r.chatId);

/** 次 / 前のチャットの並び（同じチャットの 2 つ目からの行を除く） */
export const stepOrder = (rows: readonly VisibleRow[]): number[] => [...new Set(rangeOrder(rows))];

/** 行の、範囲に渡す並びの中の位置（ない行は -1） */
export const spotOf = (rows: readonly VisibleRow[], key: RowKey): number => rows.findIndex((r) => r.key === key);

/**
 * チャットの行を移るキーで移る先の行（from: いまの行の位置。-1 なら次で先頭・前で最後。wrap: 移るキーは端で回り込み、選ぶものに足すキーは端で止まる。
 * 決まりは stepIndex。並びが空なら null）
 */
export const stepRow = (rows: readonly VisibleRow[], from: number, step: 1 | -1, wrap: boolean): VisibleRow | null => rows[stepIndex(from, step, rows.length, wrap)] ?? null;

/**
 * 行が消えたあとにピントを移す行: 同じチャットの行（同じキーで描き直された行も入れる）のいちばん上を先に、なければ消える前と同じ位置の行
 * （位置が並びより後ろなら最後の行。lost.index は範囲に渡す並びの中の位置で、-1 なら最後の行。並びが空なら null）
 */
export function focusAfterLoss(rows: readonly VisibleRow[], lost: { chatId: number; index: number }): RowKey | null {
  return (rows.find((r) => r.chatId === lost.chatId) ?? rows.at(Math.min(lost.index, rows.length - 1)))?.key ?? null;
}
