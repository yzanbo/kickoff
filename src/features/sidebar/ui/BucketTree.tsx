import type { ComponentProps, ReactNode } from "react";
import { useFolds } from "@/foundation/ui/hooks/useFold";
import { RowBudgetScope, useRowBudgets } from "@/foundation/ui/hooks/useProgressiveRows";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import type { DragFrom } from "@/foundation/ui/kit/drag/dragKind";
import { FoldHead, type FoldHeadProps } from "@/foundation/ui/kit/FoldHead";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import type { BucketKind, ChatBucket } from "@/features/chatList/ui";
import { ChatRowList } from "./ChatRowList";
import { AFTER_PINNED } from "./foldLooks";
import { showsBucket, showsHead, type BucketView } from "./bucketViewModel";
import type { RowBucket, RowEntry } from "./rowTableModel";

type Bucket = ChatBucket<PlacedDraft>;

/**
 * まとまり 1 つの見た目（見出しの表 HeadTable が、まとまりの種類ごとに返す）。見出しを出すか・開閉・固定を分けるか・空のときの案内は
 * 行の表の view が決め、ここでは見た目だけを返す
 */
export interface HeadLook {
  /** 見出し（行の表の view が出すときだけ描く（showsHead）。開閉は BucketTree が渡す） */
  head?: Omit<FoldHeadProps, "open" | "onToggle">;
  /** 見出しと中身を包む div のクラス（既定は見出しの look.wrap。null = 包まない） */
  wrap?: string | null;
  /** 包む div に付けるもの（落とし先・並べ替え） */
  wrapProps?: ComponentProps<"div">;
  /** いちばん外を包む（hook を使う落とし先の部品で包むとき） */
  frame?: (section: ReactNode) => ReactNode;
  /** 中身を字下げするか（既定 true） */
  indent?: boolean;
  /** 中の階層の並びを包むクラス */
  childrenClass?: string;
  /** 行の一覧のクラス */
  rowsClass?: string;
}

export interface HeadContext {
  open: boolean;
  toggle(): void;
  view: BucketView;
  /** 中の階層・アーカイブ済み・固定の小見出しのとき、外のまとまり */
  parent?: Bucket;
}

/** まとまりの種類ごとの見た目（表にない種類は見出しも包みもなく中身だけ） */
export type HeadTable = Partial<Record<BucketKind, (bucket: Bucket, ctx: HeadContext) => HeadLook>>;

export interface BucketTreeProps {
  buckets: readonly RowBucket[];
  heads: HeadTable;
  renderRow(row: RowEntry): ReactNode;
  /** まとまりのいちばん上の下書きの行 */
  renderDrafts?(drafts: readonly PlacedDraft[]): ReactNode;
  /** 案内「最初のチャットを始める」（view.empty が start のとき） */
  startGuide?: ReactNode;
  /** 開閉を覚える場所（useFolds の place） */
  place: string;
  /** 覚えた開閉によらず開いて見せる（行の表の forceOpen） */
  forceOpen?: boolean;
  /** 運んでいるチャットが来た所（運んでいなければ null。ドラッグの間だけ出すまとまりと見出しを出すか: showsBucket・showsHead） */
  dragging?: DragFrom | null;
  /** 中の階層のとき、外のまとまり（BucketTree が自分で渡す） */
  parent?: RowBucket;
}

const BARE: HeadLook = { wrap: null };
const noop = () => {};

/**
 * 行の表のまとまりの木を描く（サイドバーのプロジェクトのチャット一覧・要対応）。見出しの見た目は種類ごとの表 heads、開閉は view.open の決まりで、
 * まとまりのキーで覚える。中の階層（sections）とまとまりのアーカイブ済み（archived）は同じ形で再帰する。最初に描く行の上限は、上から並ぶ順に配る（閉じているまとまりは 0）
 */
export function BucketTree(props: BucketTreeProps) {
  const { buckets, heads, place, forceOpen = false, dragging = null, parent } = props;
  // 「すべて閉じる・開く」は、見出しを出していないまとまり（まとめない all を除く）のキーもそろえる（あとで見出しが出たとき、そろえた開閉で出るように）
  const folds = useFolds(
    place,
    buckets.filter((b) => b.bucket.kind !== "all").map((b) => b.key),
  );
  const items = buckets.flatMap((row) => {
    if (!showsBucket(row.view, dragging)) return [];
    const open = folds.openOf(row.view.open, forceOpen);
    const toggle = () => folds.set(row.key, !open);
    const look = heads[row.bucket.kind]?.(row.bucket, { open, toggle, view: row.view, parent: parent?.bucket }) ?? BARE;
    return [{ row, look, open, toggle }];
  });
  const budgets = useRowBudgets(items.map((item) => (item.open ? item.row.bucket.chats.length : 0)));
  return items.map((item, i) => (
    <RowBudgetScope key={item.row.key} value={budgets[i]}>
      <BucketSection tree={props} {...item} />
    </RowBudgetScope>
  ));
}

function BucketSection({ tree, row, look, open, toggle }: { tree: BucketTreeProps; row: RowBucket; look: HeadLook; open: boolean; toggle: () => void }) {
  const body = <BucketBody tree={tree} row={row} look={look} />;
  const guide = row.view.empty?.[open ? "open" : "closed"] ?? null;
  const content =
    guide !== null ? (guide === "start" ? (tree.startGuide ?? null) : null) : row.view.head === "bare" ? body : (
      <Collapse open={open} indent={look.indent ?? true}>
        {body}
      </Collapse>
    );
  const headProps = showsHead(row.view, tree.dragging ?? null) ? look.head : undefined;
  const head = headProps && <FoldHead {...headProps} open={open} onToggle={toggle} />;
  const wrap = look.wrap === undefined ? headProps?.look.wrap : look.wrap;
  const section =
    wrap === null || wrap === undefined ? (
      <>
        {head}
        {content}
      </>
    ) : (
      <div className={wrap} {...look.wrapProps}>
        {head}
        {content}
      </div>
    );
  return look.frame ? look.frame(section) : section;
}

/** 中身: 下書き → 行（中の階層があれば、その木）→ まとまりのアーカイブ済み。固定を分けるまとまりは、固定したものを小見出しの下に分ける */
function BucketBody({ tree, row, look }: { tree: BucketTreeProps; row: RowBucket; look: HeadLook }) {
  const archived = row.archived && <BucketTree {...tree} buckets={[row.archived]} parent={row} />;
  if (row.view.splitPinned)
    return (
      <>
        <PinnedApart tree={tree} row={row} look={look} />
        {archived}
      </>
    );
  return (
    <>
      {tree.renderDrafts?.(row.drafts)}
      <Rows tree={tree} row={row} look={look} />
      {archived}
    </>
  );
}

/** 行の一覧か、中の階層の木（行のないときは何も描かない） */
function Rows({ tree, row, look }: { tree: BucketTreeProps; row: RowBucket; look: HeadLook }) {
  if (row.sections) {
    const nested = <BucketTree {...tree} buckets={row.sections} parent={row} />;
    return look.childrenClass ? <div className={look.childrenClass}>{nested}</div> : nested;
  }
  if (row.rows.length === 0) return null;
  return <ChatRowList rows={row.rows} renderRow={tree.renderRow} className={look.rowsClass} />;
}

/**
 * 固定したチャットと下書きを「固定」の小見出し（heads.pinned に外のまとまりを添えて引く）の下にまとめ、残りをその後ろに並べる
 * （状態順でも、中の階層の「固定」は重ねない）。最初に描く行の上限は、分けても元のまとまりで 1 つ
 */
function PinnedApart({ tree, row, look }: { tree: BucketTreeProps; row: RowBucket; look: HeadLook }) {
  const { pinned } = row;
  const [pinnedBudget, regularBudget] = useRowBudgets([pinned?.bucket.chats.length ?? 0, row.count]);
  const pinnedLook = pinned && (tree.heads.pinned?.(pinned.bucket, { open: true, toggle: noop, view: pinned.view, parent: row.bucket }) ?? BARE);
  return (
    <>
      {pinned && pinnedLook && (
        <RowBudgetScope value={pinnedBudget}>
          <BucketSection tree={tree} row={pinned} look={pinnedLook} open toggle={noop} />
        </RowBudgetScope>
      )}
      {(row.count > 0 || row.drafts.length > 0) && (
        <div className={pinned ? AFTER_PINNED : undefined}>
          {tree.renderDrafts?.(row.drafts)}
          <RowBudgetScope value={regularBudget}>
            <Rows tree={tree} row={row} look={look} />
          </RowBudgetScope>
        </div>
      )}
    </>
  );
}
