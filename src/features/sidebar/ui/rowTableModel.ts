// サイドバーの行の表（純粋）: まとまりの木の、まとまりごとの出し方（bucketViewModel）と行ごとの判断（行のキー・隠す項目・行の落とし先の種類・
// 子のバッジ・行の後ろの下書き・子の行）。描く部品（BucketTree・ChatRow・ChildChatRows）は表を描くだけで、キーの操作も同じ表を読む
import { nearestDepths, progressOf, type ChatTaskProgress } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { bucketMembers, headShownField, pinnedKey, type ChatBucket, type ChatGrouping, type HeadShownField } from "@/features/chatList/ui";
import { childRowKeyOf, rowKeyOf, type RowDropKind, type RowKey, type RowPlace } from "./rowKeyModel";
import { childRowsOf, type ChildRows } from "./childRowsModel";
import { PINNED_APART_VIEW, pageBucketView, type BucketView, type PageLayout } from "./bucketViewModel";
import { splitPinned } from "./bucketTreeModel";
import type { DraftsAfter } from "./sidebarDrafts";

type Bucket = ChatBucket<PlacedDraft>;

/** 行 1 つ（チャットの行。子の行も同じ形） */
export interface RowEntry {
  key: RowKey;
  chat: Chat;
  /** 見出しと同じことを言うので出さない項目（null = 出す。まとまりの外の行・見出しと違うタスクの子の行には当てない） */
  hide: HeadShownField | null;
  /** 行の落とし先（null = 受けない: 要対応の置き場の行。並べ替えると見えていないグループの中の並びが変わり、手動の並びに切り替わるため） */
  drop: RowDropKind | null;
  /** 名前の前に子チャットの深さのバッジを付ける（状態・要対応で絞って、子チャットが親の外に 1 行で並ぶとき） */
  childMark: boolean;
  /** どのプロジェクトのチャットかの印（プロジェクトをまたぐ一覧の行。null = 付けない） */
  project: Project | null;
  /** 行に塗る進み（作業を頼まれたチャットか、その代わりに出す先祖の行だけ） */
  progress: ChatTaskProgress | null;
  /** 行のすぐ後ろに置く下書き（手動の並びで、タブの列の位置に合わせたもの） */
  draftsAfter: readonly PlacedDraft[];
  /** 子の行（null = 子を描かない） */
  children: ChildRows<RowEntry> | null;
}

/** まとまり 1 つ（中の階層・アーカイブ済み・固定の小見出しも同じ形） */
export interface RowBucket {
  /** まとまりのキー（開閉の覚え・React の key） */
  key: string;
  /** 見出しを描く元（名前・グループ・タスク・作業場所。行は rows を描く） */
  bucket: Bucket;
  view: BucketView;
  /** 中身のいちばん上の下書き（固定を分けたときは残りの下書き） */
  drafts: readonly PlacedDraft[];
  /** 行（中の階層があれば空） */
  rows: readonly RowEntry[];
  /** 中の階層（null = 行を並べる） */
  sections: readonly RowBucket[] | null;
  /** 固定を分けたときの「固定」の小見出しのまとまり（固定したものがなければ null） */
  pinned: RowBucket | null;
  /** まとまりのいちばん下のアーカイブ済み */
  archived: RowBucket | null;
  /** 中のチャットの数（中の階層の分も。固定を分けたときは残りの数） */
  count: number;
}

/** 1 ページ（プロジェクト）か一覧の上の要対応の行の表 */
export interface RowTable {
  /** 上から描くまとまり */
  buckets: readonly RowBucket[];
  /** 検索・絞り込みの間は、覚えた開閉によらず開いて見せる */
  forceOpen: boolean;
}

export const NO_ROWS: readonly RowEntry[] = [];
const NO_DRAFTS: readonly PlacedDraft[] = [];

export interface PageRowsInput {
  projectId: number;
  layout: PageLayout & { grouping: ChatGrouping };
  forceOpen: boolean;
  /** 状態・要対応で絞っている（子チャットも親の外に 1 行で並ぶので、子だと分かるバッジを付ける） */
  childMark: boolean;
  draftsAfter: DraftsAfter;
  /** 親の ID → 子チャット（サイドバーの一覧には並べず、親の行の中に開閉で出す） */
  childrenOf: ReadonlyMap<number, readonly Chat[]>;
  /** 手動の並べ替えの範囲（useChatOrder の scope。範囲にないチャットの行は、子にする・親から外す落とし先だけ） */
  reorderScope: ReadonlyMap<number, string>;
}

/**
 * 1 ページの行の表（buckets は pageBucketsModel の上から並ぶまとまり）。要対応のまとまりの行（その下の子も）は置き場 waiting、ほかは list。
 * 要対応・いちばん外の「固定」の行はまとまりの外の行で、どのグループ・作業場所かがわかるよう項目を隠さない
 */
export function pageRowTable(buckets: readonly Bucket[], input: PageRowsInput): RowTable {
  const { layout } = input;
  // まとまりの中の行で隠す項目（グループは、自分で作ったグループの見出しを出しているときだけ）
  const headField = layout.grouping === "group" && !layout.showGroups ? null : headShownField(layout.grouping);
  const topPinned = pinnedKey(input.projectId);

  // 置き場ごとの、作業を頼まれたチャットの代わりに塗ってよい行の深さ（親と、親の外にも並ぶ子の両方に出さない）。閉じた見出しの中の行も数える
  // （数えないと、見出しを開け閉めするたびに青がほかの行へ動く）
  const nearest: Record<"waiting" | "list", ReadonlyMap<number, number>> = {
    waiting: nearestDepths(buckets.filter((b) => b.kind === "waiting").flatMap(bucketMembers)),
    list: nearestDepths(buckets.filter((b) => b.kind !== "waiting").flatMap(bucketMembers)),
  };
  /** 行に出す進み。own = この行が作業を頼まれたチャット・carried = 頼まれたチャットの代わりに、この行か下の開閉の行が出すもの */
  const progressAt = (chat: Chat, place: "waiting" | "list", parent: { worker: number | null } | null) => {
    const p = progressOf(chat);
    if (!p || p.depth === 0) return { own: p, carried: null };
    const allowed = parent ? parent.worker === p.worker_chat_id : nearest[place].get(p.worker_chat_id) === p.depth;
    return { own: null, carried: allowed ? p : null };
  };

  // parent: 子の行なら親の行のキーと、代わりに出してよい作業を頼まれたチャット（worker。null = 代わりは出さない）。headTask: 子の行の上のタスク別の見出しのタスク（子は親と同じタスクにつながるが、比べるのは行ごと）
  const entry = (chat: Chat, place: RowPlace, outside: boolean, parent: { key: RowKey; worker: number | null } | null, headTask: number | undefined): RowEntry => {
    const key = parent ? childRowKeyOf(parent.key, chat.id) : rowKeyOf(place, chat.id);
    const inWaiting = place === "waiting";
    // タスク別では、まとまりの外でない行は自分のタスクの見出し（中の固定・状態の小見出しも）の下にある。子の行は親の見出しの下
    const head = parent ? headTask : layout.grouping === "task" && !outside ? chat.task?.number : undefined;
    const { own, carried } = progressAt(chat, inWaiting ? "waiting" : "list", parent);
    // 子の行は、要対応の下なら要対応の置き場のまま（まとまりの外）
    const children = childRowsOf(chat, input.childrenOf, (child) => entry(child, place, inWaiting, { key, worker: carried?.worker_chat_id ?? null }, head), carried);
    return {
      key,
      chat,
      hide: outside ? null : headField === "task" ? (head !== undefined && chat.task?.number === head ? "task" : null) : headField,
      // 子チャットの行は並べ替えない（親から外す落とし先だけ）
      drop: inWaiting ? null : chat.parent_chat_id !== null || !input.reorderScope.has(chat.id) ? "child" : "reorder",
      childMark: input.childMark && chat.parent_chat_id !== null,
      project: null,
      // 要対応の行の後ろには下書きを並べない
      draftsAfter: inWaiting ? NO_DRAFTS : (input.draftsAfter.get(chat.id) ?? NO_DRAFTS),
      // 下の行が引き受けたら（開閉の行か、その中の行が塗る）、この行には塗らない
      progress: own ?? (children?.progress ? null : carried),
      children,
    };
  };
  const rowsOf = (chats: readonly Chat[], at: Bucket): readonly RowEntry[] => {
    const place: RowPlace = at.kind === "waiting" ? "waiting" : "list";
    const outside = place === "waiting" || at.key === topPinned;
    return chats.length === 0 ? NO_ROWS : chats.map((chat) => entry(chat, place, outside, null, undefined));
  };

  const rowBucket = (b: Bucket, parent: Bucket | null): RowBucket => {
    const view = pageBucketView(b, parent, layout);
    const archived = b.archived ? rowBucket(b.archived, b) : null;
    if (!view.splitPinned) {
      return { key: b.key, bucket: b, view, drafts: b.drafts, rows: b.children ? NO_ROWS : rowsOf(b.chats, b), sections: b.children?.map((s) => rowBucket(s, b)) ?? null, pinned: null, archived, count: b.chats.length };
    }
    // 固定したチャットと下書きを「固定」の小見出しの下に分ける（状態順でも、中の階層の「固定」は重ねない）
    const split = splitPinned(b);
    const pinned: RowBucket | null = split.hasPinned
      ? { key: split.pinned.key, bucket: split.pinned, view: PINNED_APART_VIEW, drafts: split.pinned.drafts, rows: rowsOf(split.pinned.chats, split.pinned), sections: null, pinned: null, archived: null, count: split.pinned.chats.length }
      : null;
    return {
      key: b.key,
      bucket: b,
      view,
      drafts: split.regularDrafts,
      rows: split.regularSections ? NO_ROWS : rowsOf(split.regularChats, b),
      sections: split.regularSections?.map((s) => rowBucket(s, b)) ?? null,
      pinned,
      archived,
      count: split.regularChats.length,
    };
  };
  return { buckets: buckets.map((b) => rowBucket(b, null)), forceOpen: input.forceOpen };
}
