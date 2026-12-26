// サイドバーの見え方の組（表のテスト・snap-all・e2e が同じ組を使う。テストからだけ使う。snap-all・e2e は画面のページで開発の Vite から import する）。
// 値の一覧は保存の宣言（viewSettings.ts の VIEW_SETTINGS が指す、各機能の storage.ts）から作る: choice は choices、flag は [false, true]。
// メニューの並び（VIEW_FIELDS の choices）は画面の順なので使わない（同じ値の集まりかは viewFields.test.ts が見る）
import type { Setting } from "@/foundation/ui/storage";
import { crossed, distinctCombos, eachOneChanged, namedCombo, BASE_COMBO, type Combo, type ValueTable } from "@shared/foundation/testing/combos";
import type { Chat } from "@shared/chat/types";
import { chatStateOf, type CountedColumn } from "@shared/chat/stateCounts";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { makeWorktree } from "@shared/foundation/testing/data";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { byActive } from "@/features/chat/ui";
import { chatListOptions } from "@/features/chatList/ui";
import { arrangeBuckets, bucketChats, chatListOrder, type BucketContext } from "@/features/chatList/ui/testing";
import { ungroupedPosition } from "@/features/groups/ui";
import { DEFAULT_SIDEBAR_VIEWS } from "./initialViews";
import { parseSidebarViewState, sameSidebarViewState } from "./viewFields";
import { VIEW_KEYS, VIEW_SETTINGS, type SidebarViewState, type ViewKey } from "./viewSettings";
import { draftSlots, keepEmptyBucket, mainRowChats, pageBuckets, pageChats, pageFlags, type PageBuckets } from "./pageBucketsModel";
import { pageRowTable, type RowTable } from "./rowTableModel";
import { inboxRowTable, type InboxTable } from "./inboxRowsModel";
import { inboxBuckets, inboxByProject, inboxSections } from "./inboxOrder";
import { splitPinnedDrafts, type DraftsAfter } from "./sidebarDrafts";

type Value = string | boolean;

/** 宣言の選べる値（choice は choices、flag は [false, true]） */
function declaredValues(setting: Setting<Value>): readonly Value[] {
  if ("choices" in setting) return (setting as { choices: readonly string[] }).choices;
  if (typeof setting.initial === "boolean") return [false, true];
  throw new Error(`選べる値の分からない設定です: ${setting.key}`);
}

/** 項目ごとの選べる値（宣言の順。項目の順は VIEW_KEYS） */
export function sidebarViewValues(): ValueTable<SidebarViewState> {
  return Object.fromEntries(VIEW_KEYS.map((k) => [k, declaredValues(VIEW_SETTINGS[k] as Setting<Value>)])) as unknown as ValueTable<SidebarViewState>;
}

/** 項目ごとに、行の並びに効くか（order）見た目だけか（look）。項目を足すと、ここに書くまで型の検査で落ちる */
export const SIDEBAR_VIEW_EFFECTS = {
  layout: "order",
  projectOrder: "order",
  projectCompact: "look",
  showArchivedProjects: "order",
  grouping: "order",
  chatOrder: "order",
  chatCompact: "look",
  showArchivedChats: "order",
  waitingOn: "order",
  waitingScope: "order",
  waitingOrder: "order",
} as const satisfies Record<ViewKey, "order" | "look">;

/** 並びに効く項目 */
export const SIDEBAR_ORDER_KEYS = VIEW_KEYS.filter((k) => SIDEBAR_VIEW_EFFECTS[k] === "order");

/** 初めのビュー「標準」の見え方（組の基準） */
export function standardSidebarView(): SidebarViewState {
  const state = parseSidebarViewState(DEFAULT_SIDEBAR_VIEWS[0]?.state);
  if (!state) throw new Error("初めのビュー「標準」が読めません");
  return state;
}

/** 効き合う組（項目の名前だけ。基準の上で掛け合わせる） */
export const SIDEBAR_CROSSED_KEYS: readonly (readonly ViewKey[])[] = [
  ["grouping", "chatOrder"],
  ["waitingScope", "waitingOrder", "layout"],
];

/**
 * 直しの履歴で壊れた組（項目と値の名前だけ。基準「標準」は要対応がオン・一覧の上に）。
 * 縦並び × 要対応 × しまったプロジェクトの見出し・要対応「プロジェクト内」× 手動の並び・タスクの状態別 × 要対応と固定（固定は決まったデータ）・
 * 共通の枠が 0 件（決まったデータに共通のチャットはない。縦並びで共通のページを出す）
 */
export const SIDEBAR_BROKEN_VIEWS: readonly Partial<SidebarViewState>[] = [
  { layout: "stack", showArchivedProjects: true },
  { waitingScope: "project", chatOrder: "manual" },
  { grouping: "taskState" },
  { layout: "stack", waitingOn: false },
];

/** snap-all・比べる本の組: 基準・1 項目ずつ変えた組・効き合う組・壊れた組（効かない項目を変えただけの組は除く。前に出た組を残す） */
export function sidebarViewCombos(): Combo<SidebarViewState>[] {
  const table = sidebarViewValues();
  const base = standardSidebarView();
  const combos = [
    { name: BASE_COMBO, state: base },
    ...eachOneChanged(table, base),
    ...SIDEBAR_CROSSED_KEYS.flatMap((keys) => crossed(table, base, keys)),
    ...SIDEBAR_BROKEN_VIEWS.map((patch) => namedCombo(table, base, patch)),
  ];
  return distinctCombos(combos, sameSidebarViewState);
}

/** 並びに効く項目のすべての組（不変条件のテスト。効かない項目を変えただけの組は除く。見た目だけの項目は基準のまま） */
export function sidebarOrderCombos(): Combo<SidebarViewState>[] {
  return distinctCombos(crossed(sidebarViewValues(), standardSidebarView(), SIDEBAR_ORDER_KEYS), sameSidebarViewState);
}

// ── 行の表のテストのデータ（表のテスト・不変条件が使う） ──

/** データの軸（並びに効く見え方のすべての組と、各値を 1 つずつ変えて掛ける） */
export interface RowData {
  /** ページの絞り込み: search = 検索語「チャット1」/ state = 見出しの状態の数「回答待ち」（親 6 と子 7 が合い、孫 8 が 2 か所に出る） */
  filter: "none" | "search" | "state";
  /** 下書き（グループ 1 へ・固定・作成先なし・タスク 1 につなぐ。手動の並びでは作成先なしをチャット 5 の後ろに置く） */
  drafts: boolean;
  /** 固定したチャット（グループ 1 の 1 と、グループなし・作業場所 /wt/a の 4） */
  pinned: boolean;
  /** アーカイブ済み（親のないチャット 9 と、アーカイブした子の 3 つの形: ① 親 10 ごと / ② 親 12 の子がすべて / ③ 親 14 の子の一部） */
  archived: boolean;
  /** チャットも下書きもないページ: user = 利用者のプロジェクト（案内「最初のチャットを始める」）/ common = 共通の枠（案内は CommonChatsEmpty に任せる） */
  empty: "no" | "user" | "common";
  /** No Chat Group の覚えた位置: between = グループ 1 のあと（1）/ unset = 覚えていない（-1。サイドバーはいちばん下） */
  ungrouped: "between" | "unset";
}

export const BASE_ROW_DATA: RowData = { filter: "none", drafts: true, pinned: true, archived: true, empty: "no", ungrouped: "between" };

/** 基準のデータから 1 項目ずつ変えたもの（基準も入れる） */
export const ROW_DATA_VARIANTS: readonly RowData[] = [
  BASE_ROW_DATA,
  { ...BASE_ROW_DATA, filter: "search" },
  { ...BASE_ROW_DATA, filter: "state" },
  { ...BASE_ROW_DATA, drafts: false },
  { ...BASE_ROW_DATA, pinned: false },
  { ...BASE_ROW_DATA, archived: false },
  { ...BASE_ROW_DATA, empty: "user" },
  { ...BASE_ROW_DATA, empty: "common" },
  { ...BASE_ROW_DATA, ungrouped: "unset" },
];

const PROJECT = 1;
const ARCHIVED_AT = "2026-11-02T00:00:00Z";
/** 回答待ち（承認を待つ依頼がある）チャット: 親 6 と子 7 */
const PENDING: ReadonlySet<number> = new Set([6, 7]);
const draft = (key: string, patch: Partial<PlacedDraft> = {}): PlacedDraft => ({ key, projectId: PROJECT, text: "", panel: "main", showing: false, pinned: false, ...patch });
const DRAFTS = [draft("d1", { group: 1 }), draft("d2", { pinned: true }), draft("d3"), draft("d4", { task: { number: 1, name: "タスク1" } })];

/** プロジェクト 1 のチャット（子・アーカイブ済みも。グループ 1・2、作業場所 /wt/a、タスク 1（実装中）・2（完了。チャット 3）） */
export function rowDataChats(d: RowData): Chat[] {
  if (d.empty !== "no") return [];
  const task = makeChatTask(1, "direct", { state: "implementing" });
  // 完了のタスクのまとまりは、チャットがあるときだけ出る
  const doneTask = makeChatTask(2, "direct", { state: "done" });
  return [
    makeChat(1, { group_id: 1, pinned: d.pinned, unread: true }),
    makeChat(2, { group_id: 1 }),
    makeChat(3, { group_id: 2, status: "failed", task: doneTask }),
    makeChat(4, { worktree_path: "/wt/a", branch: "a", task, pinned: d.pinned }),
    makeChat(5),
    // 回答待ちの親 6 → 回答待ちの子 7 → 未読の孫 8（子は親と同じタスク）
    makeChat(6, { group_id: 2, task }),
    makeChat(7, { parent_chat_id: 6, task }),
    makeChat(8, { parent_chat_id: 7, unread: true, task }),
    ...(d.archived
      ? [
          makeChat(9, { group_id: 1, archived_at: ARCHIVED_AT }),
          makeChat(10, { group_id: 2, archived_at: ARCHIVED_AT }),
          makeChat(11, { parent_chat_id: 10, archived_at: ARCHIVED_AT }),
          makeChat(12),
          makeChat(13, { parent_chat_id: 12, archived_at: ARCHIVED_AT }),
          makeChat(14, { group_id: 1 }),
          makeChat(15, { parent_chat_id: 14, unread: true }),
          makeChat(16, { parent_chat_id: 14, archived_at: ARCHIVED_AT }),
        ]
      : []),
  ];
}

/** まとまり分けの店の代わり（グループ 1・2、作業場所 /wt/a、タスク 1・2） */
const CONTEXT: BucketContext = {
  pending: PENDING,
  groupsOf: (id) => (id === PROJECT ? [makeGroup(1), makeGroup(2)] : []),
  worktreesOf: () => [makeWorktree("/repo", { branch: "main", main: true }), makeWorktree("/wt/a", { branch: "a" })],
  tasksOf: () => [
    { number: 1, name: "タスク1", state: "implementing", state_changed_at: ARCHIVED_AT },
    { number: 2, name: "タスク2", state: "done", state_changed_at: ARCHIVED_AT },
  ],
};

const stateOfChat = (chat: Chat) => chatStateOf(chat, PENDING);

/** 親の ID → 子（画面の useChildChats と同じく、アーカイブ済みは出すときだけ） */
function childrenOfChats(all: readonly Chat[], archived: boolean): Map<number, Chat[]> {
  const map = new Map<number, Chat[]>();
  for (const chat of all) if (chat.parent_chat_id !== null && (archived || !chat.archived_at)) map.set(chat.parent_chat_id, [...(map.get(chat.parent_chat_id) ?? []), chat]);
  for (const list of map.values()) list.sort(byActive);
  return map;
}

/** ページに並べるチャット（親のないもの。アーカイブ済みは出すときだけ。WorkspacePage が useWorkspaceRows・useChatRowReorder に渡すもの） */
const topLevelChats = (view: SidebarViewState, all: readonly Chat[]): Chat[] => all.filter((c) => c.parent_chat_id === null && (view.showArchivedChats || !c.archived_at)).sort(byActive);

/** 1 ページの行の表（useWorkspaceRows と同じ順に純粋な関数を呼ぶ。下書きの置き場はタブの列の代わりに、手動の並びで作成先なしの下書きをチャット 5 の後ろに置く） */
export function pageTableOf(view: SidebarViewState, d: RowData): { table: RowTable; page: PageBuckets; chats: readonly Chat[] } {
  const all = rowDataChats(d);
  const keyword = d.filter === "search" ? "チャット1" : "";
  const stateFilter: CountedColumn | null = d.filter === "state" ? "needs_input" : null;
  const flags = pageFlags({ ...view, keyword, stateFilter });
  const chats = topLevelChats(view, all);
  const counted = all.filter((c) => !c.archived_at);
  const shown = pageChats(chats, counted, { matches: (c) => c.title.includes(keyword), stateOf: stateOfChat, waitingOnly: flags.waitingOnly, stateFilter, showArchived: view.showArchivedChats });
  const { drafts, pinnedDrafts } = splitPinnedDrafts(d.drafts && d.empty === "no" ? DRAFTS : [], view.grouping === "none");
  // useChatListBuckets と同じく並べ直す。No Chat Group の位置は、useGroupSections と同じく覚えた値を解いてから渡す（覚えていなければいちばん下）
  const place = { at: ungroupedPosition(d.ungrouped === "between" ? [1] : null, [1, 2], true), groupIds: [1, 2] };
  const buckets = arrangeBuckets(
    bucketChats(shown, {
      ...CONTEXT,
      ...chatListOptions(view.grouping, view.chatOrder),
      project: PROJECT,
      drafts: flags.nestedDrafts && flags.showDrafts ? drafts : [],
      keepEmpty: keepEmptyBucket(flags.filtering),
    }),
    place,
  );
  const mainRows = mainRowChats(buckets);
  const topDrafts = flags.showDrafts && !flags.nestedDrafts ? drafts : [];
  const placed = draftSlots(buckets, flags.nestedDrafts, topDrafts, mainRows).flatMap((slot) => slot.drafts.filter((x) => x.key === "d3" && slot.chats.some((c) => c.id === 5)));
  const draftsAfter: DraftsAfter = view.chatOrder === "manual" && placed.length > 0 ? new Map([[5, placed]]) : new Map();
  const waitingTop = flags.showWaitingTop ? inboxSections(counted, stateOfChat, (chat) => chat.active_at).flatMap((s) => s.chats) : [];
  const page = pageBuckets({
    projectId: PROJECT,
    buckets,
    mainRows,
    grouping: view.grouping,
    hasGroups: true,
    waitingTop,
    topDrafts,
    pinnedDrafts: flags.showDrafts ? pinnedDrafts : [],
    draftsAfter,
    filtering: flags.filtering,
    visibleCount: shown.filter((c) => !c.archived_at).length,
    commonEmpty: d.empty === "common",
  });
  const scope = new Map(chats.map((c) => [c.id, "scope"]));
  const table = pageRowTable(page.buckets, { projectId: PROJECT, layout: page.layout, forceOpen: flags.filtering, childMark: flags.childMark, draftsAfter, childrenOf: childrenOfChats(all, view.showArchivedChats), reorderScope: scope });
  return { table, page, chats: all };
}

/**
 * サイドバーの並びを写す所（行の並べ替えで保存する並び・下書きの置き場・タブの列。useChatOrder）の並び: ページと同じチャットを、絞り込まず、
 * No Chat Group の位置を渡さずに分ける（No Chat Group はグループのいちばん下）
 */
export function copyOrderOf(view: SidebarViewState, d: RowData): ReturnType<typeof chatListOrder> {
  return chatListOrder(arrangeBuckets(bucketChats(topLevelChats(view, rowDataChats(d)), { ...CONTEXT, ...chatListOptions(view.grouping, view.chatOrder), project: PROJECT })), false);
}

/** 一覧の上の要対応の行の表（WaitingInbox と同じ。状態順はプロジェクトの印を添える） */
export function inboxTableOf(order: SidebarViewState["waitingOrder"], variant: "top" | "list", d: RowData): InboxTable {
  const counted = rowDataChats(d).filter((c) => !c.archived_at);
  const project = { id: PROJECT, name: "alpha" } as Parameters<typeof inboxBuckets>[1][number]["project"];
  const since = (chat: Chat) => chat.active_at;
  const buckets = order === "status" ? inboxBuckets(inboxSections(counted, stateOfChat, since), []) : inboxBuckets([], inboxByProject([project], () => counted, stateOfChat, since));
  return inboxRowTable(buckets, variant, order === "status" ? () => project : null);
}
