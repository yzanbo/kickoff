// サイドバーのまとまりの出し方（純粋）: 見出しの形・開閉の決まり・固定を分けるか・空のときの案内・ドラッグの間だけ出すか。
// 描く部品（BucketTree）はこの結果を描くだけで、見出しの表（*Heads.tsx）は見出しの見た目だけを返す
import { ALWAYS_OPEN, foldRule, type FoldRule } from "@/foundation/ui/hooks/foldRule";
import type { DragFrom } from "@/foundation/ui/kit/drag/dragKind";
import { opensByDefault, type BucketKind, type ChatBucket } from "@/features/chatList/ui";

/**
 * 見出し: fold = 開閉する見出し / dragging = 開閉する見出しを、チャットをドラッグしている間だけ（ほかの間は none と同じ）/
 * none = 見出しなし（中身は開閉の包みに入れる）/ bare = 見出しも開閉の包みもなく、中身だけ
 */
export const HEAD_FORMS = ["fold", "dragging", "none", "bare"] as const;
export type HeadForm = (typeof HEAD_FORMS)[number];

/** 中身の代わりに描く案内: start = 「最初のチャットを始める」/ nothing = 何も描かない */
export const EMPTY_GUIDES = ["start", "nothing"] as const;
export type EmptyGuide = (typeof EMPTY_GUIDES)[number];
/** 開いているときと閉じているときの案内（null = 案内を出さず、中身をいつもどおり描く） */
export interface EmptyGuides {
  open: EmptyGuide | null;
  closed: EmptyGuide | null;
}

export interface BucketView {
  head: HeadForm;
  open: FoldRule;
  /** 見出しの下の一覧（グループの見出しを出していないときの一覧・まとめないときの all） */
  main: boolean;
  /** 固定したチャット・下書きを「固定」の小見出しの下に分け、残りをその後ろに並べる */
  splitPinned: boolean;
  /** 中身の代わりの案内（null = 案内のないまとまり） */
  empty: EmptyGuides | null;
  /** まとまりごと、このウィンドウのチャットをドラッグしている間だけ出す（空の「タスクなし」。タスクから外す落とし先として） */
  whileDragging: boolean;
}

/** 見出しを描くか（from は運んでいるチャットが来た所。運んでいなければ null。グループの落とし先は、ほかのウィンドウから運んだものも受ける） */
export const showsHead = (view: BucketView, from: DragFrom | null): boolean => view.head === "fold" || (view.head === "dragging" && from !== null);

/** まとまりを描くか（タスクの落とし先は、このウィンドウで運んでいるものだけを受ける） */
export const showsBucket = (view: BucketView, from: DragFrom | null): boolean => !view.whileDragging || from === "local";

/** ページのまとまりの出し方を決めるのに要る、ページの組み立ての結果（pageBucketsModel） */
export interface PageLayout {
  /** 見出しの下の一覧のまとまりのキー */
  mainKey: string;
  /** 自分で作ったグループの見出しを出すか */
  showGroups: boolean;
  /** 「No Chat Group」の見出しをいつも出すか（出さなければ、ドラッグの間だけ出す） */
  ungroupedHead: boolean;
  /** 見出しの下の一覧の案内 */
  guides: EmptyGuides;
  /** まとまりのキー → 下書きの数（手動の並びで行の後ろに置いたものも。見出しの数に足す） */
  draftCounts: ReadonlyMap<string, number>;
}

type Bucket = Pick<ChatBucket, "key" | "kind" | "task" | "chats" | "archived">;

const BASE: BucketView = { head: "fold", open: ALWAYS_OPEN, main: false, splitPinned: false, empty: null, whileDragging: false };
/** 覚えた開閉（覚えていなければ、アーカイブ済み・完了と取消のタスクは閉じる） */
const remembered = (b: Bucket): FoldRule => foldRule(b.key, opensByDefault(b));
const folded = (b: Bucket): BucketView => ({ ...BASE, open: remembered(b) });
const section = (b: Bucket): BucketView => ({ ...folded(b), splitPinned: true });
/** 見出しも包みもないまとまり（まとめない all は開閉を覚えない） */
const bare = (b: Bucket): BucketView => ({ ...BASE, head: "bare", open: b.kind === "all" ? ALWAYS_OPEN : remembered(b) });
const mainView = (page: PageLayout, splitPinned: boolean): BucketView => ({ ...BASE, head: "none", main: true, splitPinned, empty: page.guides });

/** サイドバーのプロジェクトのページのまとまりの出し方（種類ごと。中の階層・アーカイブ済みは parent が外のまとまり） */
const PAGE_VIEWS: Record<BucketKind, (b: Bucket, parent: Bucket | null, page: PageLayout) => BucketView> = {
  // プロジェクト内の要対応
  waiting: folded,
  // まとめないときの一覧と、いちばん上の下書き
  all: (b, _parent, page) => (b.key === page.mainKey ? mainView(page, false) : bare(b)),
  // 固定（グループ・作業場所の中の固定は、分けたときの小見出し）
  pinned: (b, parent) => (parent ? { ...BASE, head: "bare" } : folded(b)),
  group: section,
  // グループの見出しを出していなければ見出しの下の一覧。出していれば、見出しを隠しても覚えた開閉のまま包み、ドラッグの間だけ見出しを
  // グループから外す落とし先として出す（中身がなく、見出しがないと落とす高さがない）
  ungrouped: (b, _parent, page) => (page.showGroups ? { ...section(b), head: page.ungroupedHead ? "fold" : "dragging", empty: page.guides } : mainView(page, true)),
  worktree: section,
  status: section,
  task: section,
  // 空の「タスクなし」は、ドラッグの間だけ外す落とし先として出す
  untasked: (b, _parent, page) => ({ ...section(b), whileDragging: b.chats.length + (page.draftCounts.get(b.key) ?? 0) === 0 && !b.archived }),
  archived: folded,
  project: bare,
  other: bare,
  taskPhase: bare,
};

export const pageBucketView = (b: Bucket, parent: Bucket | null, page: PageLayout): BucketView => PAGE_VIEWS[b.kind](b, parent, page);

/** 一覧の上の要対応のまとまりの出し方（状態・プロジェクトの見出し。固定は分けない） */
const INBOX_VIEWS: Record<BucketKind, (b: Bucket) => BucketView> = {
  status: folded,
  project: folded,
  waiting: bare,
  all: bare,
  pinned: bare,
  group: bare,
  ungrouped: bare,
  worktree: bare,
  task: bare,
  untasked: bare,
  archived: bare,
  other: bare,
  taskPhase: bare,
};

export const inboxBucketView = (b: Bucket): BucketView => INBOX_VIEWS[b.kind](b);

/** 固定を分けたときの「固定」の小見出しのまとまり（いつも開いて、中身だけを描く） */
export const PINNED_APART_VIEW: BucketView = { ...BASE, head: "bare" };
