// サイドバーの 1 プロジェクトのページのまとまり（純粋）: 出すチャットの絞り込みと、上から並ぶまとまりの組み立て・「No Chat Group」の見出し・
// 見出しの下の一覧の空のときの案内。分けて並べ直す（No Chat Group をグループの並びの中の位置に置く）のは chatList（useWorkspaceRows が useChatListBuckets で呼ぶ）。
// ここは、その並びにサイドバーだけの並べ直し（要対応・いちばん上の下書き・見出しの下の一覧）を足す
import { boardColumnOf, needsAttention } from "@shared/chat/state";
import { EMPTY_STATE_COUNTS, type CountedColumn } from "@shared/chat/stateCounts";
import type { AgentState, Chat } from "@shared/chat/types";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { pinnedKey, projectKey, type BucketHead, type ChatBucket, type ChatGrouping } from "@/features/chatList/ui";
import { unplacedDrafts, type DraftSlot, type DraftsAfter } from "./sidebarDrafts";
import type { EmptyGuide, EmptyGuides, PageLayout } from "./bucketViewModel";
import type { SidebarViewState } from "./viewSettings";

type Bucket = ChatBucket<PlacedDraft>;

const ZERO = EMPTY_STATE_COUNTS;
const NO_DRAFTS: PlacedDraft[] = [];

/** ページの見え方: サイドバーのビューの値のうちページの行に効くものと、ページの検索・見出しの状態の数での絞り込み */
export type PageView = Pick<SidebarViewState, "grouping" | "chatOrder" | "waitingOn" | "waitingScope" | "waitingOrder"> & {
  /** 検索語（プロジェクトの検索欄か、すべてのプロジェクトをまたぐ検索欄。空 = 検索しない） */
  keyword: string;
  /** 見出しの状態の数を押して絞った状態（null = 絞らない） */
  stateFilter: CountedColumn | null;
};

/** 見え方から決まる、ページの絞り込みと出し方 */
export interface PageFlags {
  /** 要対応（回答待ち・未読・失敗）だけを出す（表示が「プロジェクトで絞る」のときだけ） */
  waitingOnly: boolean;
  /** 検索・要対応・状態で絞り込んでいる（まとまりを開いて見せ、空のまとまりは隠す） */
  filtering: boolean;
  /** 下書きを出す（自分が続きを書くものなので「要対応」でも出す。検索・状態での絞り込み中は出さない） */
  showDrafts: boolean;
  /** 下書きを作成先のまとまりの中に置く（まとめないときは、いちばん上と「固定」） */
  nestedDrafts: boolean;
  /** 要対応を「プロジェクト内の上に」まとめる（検索・状態で絞っている間は出さない） */
  showWaitingTop: boolean;
  /** 子チャットに子のバッジを付ける（状態・要対応で絞ると、子チャットも親の外に 1 行で並ぶため） */
  childMark: boolean;
}

export function pageFlags(v: PageView): PageFlags {
  const waitingOnly = v.waitingOn && v.waitingScope === "only" && v.waitingOrder === "project";
  return {
    waitingOnly,
    filtering: Boolean(v.keyword) || waitingOnly || v.stateFilter !== null,
    showDrafts: !v.keyword && v.stateFilter === null,
    nestedDrafts: v.grouping !== "none",
    showWaitingTop: v.waitingOn && v.waitingScope === "project" && !v.keyword && v.stateFilter === null,
    childMark: v.stateFilter !== null || waitingOnly,
  };
}

/** 出すチャットの絞り込み（検索・要対応だけ・見出しの状態の数） */
export interface PageFilter {
  /** 検索に合うか（プロジェクトの検索欄か、すべてのプロジェクトをまたぐ検索欄。名前と、やり取りの中身） */
  matches: (chat: Chat) => boolean;
  stateOf: (chat: Chat) => AgentState;
  /** 要対応（回答待ち・未読・失敗）だけを出す */
  waitingOnly: boolean;
  /** 見出しの状態の数を押して絞った状態（null = 絞らない） */
  stateFilter: CountedColumn | null;
  /** アーカイブ済みを出す */
  showArchived: boolean;
}

/**
 * 出すチャット: アーカイブしていないものは検索・要対応・状態で絞り、アーカイブ済みは（出すときだけ）検索で絞る（要対応・状態で絞っているときは出さない。
 * 作業中・回答待ち・未読・失敗はアーカイブしていないチャットだけを数えるので、出すと数と合わない）。要対応・状態で絞るときは、合う子チャット（counted から）も
 * 親の外の行として並べる
 */
export function pageChats(chats: readonly Chat[], counted: readonly Chat[], f: PageFilter): Chat[] {
  const fits = (chat: Chat) => {
    const state = f.stateOf(chat);
    return f.matches(chat) && (!f.waitingOnly || needsAttention(state)) && (f.stateFilter === null || boardColumnOf(state) === f.stateFilter);
  };
  const top = chats.filter((chat) => (chat.archived_at ? f.showArchived && !f.waitingOnly && f.stateFilter === null && f.matches(chat) : fits(chat)));
  if (!f.waitingOnly && f.stateFilter === null) return top;
  const children = counted.filter((chat) => chat.parent_chat_id !== null && fits(chat));
  return children.length > 0 ? [...top, ...children] : top;
}

// 空でも作るまとまりの決まりは 2 つだけ作って使い回す（useChatBuckets は keepEmpty が替わるとまとまり分けをやり直すため）
const KEEP_GROUPS = (head: BucketHead) => head.kind === "group" || head.kind === "ungrouped" || head.kind === "task" || head.kind === "untasked";
const KEEP_UNGROUPED = (head: BucketHead) => head.kind === "ungrouped";

/**
 * 空でも作るまとまり（bucketChats の keepEmpty）: チャットのないグループ・まだ閉じていないタスクも落とし先として出す（グループなし・タスクなしは、
 * 出すかを見出しの決まりで決めるので、いつも作っておく）。絞り込み中は「No Chat Group」だけ
 */
export const keepEmptyBucket = (filtering: boolean) => (filtering ? KEEP_UNGROUPED : KEEP_GROUPS);

/** 見出しの下に並べるまとまり（固定・アーカイブ済み・自分で作ったグループ以外） */
const isMainBucket = (b: BucketHead) => b.kind !== "pinned" && b.kind !== "archived" && b.kind !== "group";

/** 見出しの下の一覧に並ぶチャット（まとめないときの下書きを置く並び） */
export const mainRowChats = (buckets: readonly Bucket[]): Chat[] => buckets.filter(isMainBucket).flatMap((b) => b.chats);

/**
 * 手動の並びで下書きの行をチャットの行の間に置くときの、下書きと並べるチャット（固定したものは置かない）。
 * まとめるときはまとまりごと、まとめないときは見出しの下の一覧の 1 つ
 */
export function draftSlots(buckets: readonly Bucket[], nested: boolean, topDrafts: readonly PlacedDraft[], mainRows: readonly Chat[]): DraftSlot[] {
  if (nested) return buckets.filter((b) => b.drafts.length > 0).map((b) => ({ drafts: b.drafts.filter((d) => !d.pinned), chats: b.chats.filter((c) => !c.pinned) }));
  return [{ drafts: topDrafts.filter((d) => !d.pinned), chats: mainRows }];
}

export interface PageBucketsInput {
  projectId: number;
  /** 並べ直したまとまりの並び（chatList の useChatListBuckets。固定 → グループと No Chat Group（覚えた位置）→ アーカイブ済み） */
  buckets: readonly Bucket[];
  mainRows: readonly Chat[];
  grouping: ChatGrouping;
  /** プロジェクトにグループがあるか（絞り込みで出していなくても。No Chat Group の見出しを出すかに使う） */
  hasGroups: boolean;
  /** プロジェクト内の要対応（状態順。出さないときは空） */
  waitingTop: readonly Chat[];
  /** いちばん上に置く下書き（まとめないとき。手動の並びで行の後ろに置いたものも含む） */
  topDrafts: readonly PlacedDraft[];
  /** 「固定」に抜き出したピン留めの下書き（まとめないとき） */
  pinnedDrafts: readonly PlacedDraft[];
  draftsAfter: DraftsAfter;
  filtering: boolean;
  /** 絞り込んだあとのアーカイブしていないチャットの数（下書きは含めない） */
  visibleCount: number;
  /** 共通の枠でチャットがない（一覧の案内は CommonChatsEmpty に任せ、何も描かない） */
  commonEmpty: boolean;
}

export interface PageBuckets {
  /** 上から並ぶまとまり: 要対応 → いちばん上の下書き → 固定 → No Chat Group より前のグループ → 見出しの下の一覧 → 後ろのグループ → アーカイブ済み */
  buckets: Bucket[];
  layout: PageLayout & { grouping: ChatGrouping };
}

/**
 * 上から並ぶまとまり（グループと「No Chat Group」は並べ直した並びのまま。アーカイブ済みは、グループ別・作業場所別ならまとまりごとの archived、
 * まとめないときはいちばん下）。下書きはまとまりの drafts（手動の並びでチャットの行の後ろに置くものは draftsAfter に入れて、ここからは除く）
 */
export function pageBuckets(o: PageBucketsInput): PageBuckets {
  const { projectId, buckets, draftsAfter } = o;
  const showGroups = o.grouping === "group" && o.hasGroups;
  const withUnplaced = (b: Bucket): Bucket => {
    const rest = unplacedDrafts(b.drafts, draftsAfter);
    return rest === b.drafts ? b : { ...b, drafts: rest };
  };
  const main = buckets.filter(isMainBucket);
  const pinned = buckets.find((b) => b.kind === "pinned");
  const ungroupedBucket = main.find((b) => b.kind === "ungrouped");
  const ungrouped = ungroupedBucket && withUnplaced(ungroupedBucket);
  // 見出しの下の一覧: グループ別ならグループなしのまとまり、まとめないなら all、作業場所別・状態順なら見出しのまとまりを中の階層に持つ all
  const mainBucket: Bucket =
    ungrouped ?? (main[0]?.kind === "all" ? main[0] : { key: projectKey(projectId), kind: "all", label: "", chats: [...o.mainRows], drafts: [], counts: ZERO, children: main.map(withUnplaced) });
  // 固定とアーカイブ済みの間: グループは並べ直した位置のまま、見出しの下の一覧に並べるまとまり（グループ別なら No Chat Group、ほかはすべて）は
  // mainBucket 1 つにまとめて、その最初の位置に置く（グループ別では No Chat Group のまとまりはいつもある（keepEmptyBucket）。ないときはグループの後ろ）
  const firstMain = main[0];
  const middle = buckets.flatMap((b) => (b.kind === "group" ? [withUnplaced(b)] : b === firstMain ? [mainBucket] : []));
  if (firstMain === undefined) middle.push(mainBucket);
  const groups = middle.filter((b) => b.kind === "group");
  const topDrafts = unplacedDrafts([...o.topDrafts], draftsAfter);
  const tree: Bucket[] = [
    ...(o.waitingTop.length > 0 ? [{ key: `waiting:in:${projectId}`, kind: "waiting" as const, label: "要対応", chats: [...o.waitingTop], drafts: NO_DRAFTS, counts: ZERO }] : []),
    ...(topDrafts.length > 0 ? [{ key: `${projectKey(projectId)}/drafts`, kind: "all" as const, label: "", chats: [], drafts: topDrafts, counts: ZERO }] : []),
    ...(pinned || o.pinnedDrafts.length > 0
      ? [{ ...(pinned ?? { key: pinnedKey(projectId), kind: "pinned" as const, label: "固定", chats: [], counts: ZERO }), drafts: [...o.pinnedDrafts] }]
      : []),
    ...middle,
    ...buckets.filter((b) => b.kind === "archived"),
  ];
  return {
    buckets: tree,
    layout: {
      grouping: o.grouping,
      showGroups,
      mainKey: mainBucket.key,
      // グループに入れた下書きがあれば、グループなしのチャットがなくても下書きを戻す落とし先として出す
      ungroupedHead: showGroups && ungrouped !== undefined && (ungrouped.chats.length > 0 || ungrouped.drafts.length > 0 || groups.some((g) => g.drafts.length > 0) || Boolean(ungrouped.archived)),
      guides: o.commonEmpty ? { open: "nothing", closed: "nothing" } : mainGuides(o, main, pinned),
      draftCounts: new Map(buckets.filter((b) => b.drafts.length > 0).map((b) => [b.key, b.drafts.length])),
    },
  };
}

/** 見出しの下の一覧の空のときの案内（下書きは手動の並びで行の後ろに置いたものも数える。closed = 「No Chat Group」を閉じているとき） */
function mainGuides(o: PageBucketsInput, main: readonly Bucket[], pinned: Bucket | undefined): EmptyGuides {
  const mainDraftCount = main.reduce((count, b) => count + b.drafts.length, 0);
  const nothing = mainDraftCount === 0 && !main.some((b) => b.archived);
  const restCount = o.visibleCount - (pinned?.chats.length ?? 0);
  const guide = (hidden: boolean): EmptyGuide | null => {
    if ((o.filtering && restCount === 0 && nothing) || (o.visibleCount === 0 && mainDraftCount === 0 && hidden)) return "nothing";
    if (o.visibleCount === 0 && nothing) return "start";
    return o.mainRows.length === 0 && nothing ? "nothing" : null;
  };
  return { open: guide(false), closed: guide(true) };
}
