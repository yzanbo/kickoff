// board の画面のテストの補助（テストと、画面のページで読む snap-all・e2e から使う）: ボードの見え方の組（layout.ts の値の一覧から作る）と、
// ボードのモデルの表のテスト・不変条件が使う決まったデータ
import { crossed, distinctCombos, eachOneChanged, namedCombo, type Combo, type ValueTable } from "@shared/foundation/testing/combos";
import type { Chat, FeedItem } from "@shared/chat/types";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { EMPTY_GROUP_LAYOUT, type ProjectGroupLayout } from "@shared/projects/groups";
import { makeProject } from "@shared/projects/testing";
import type { Project } from "@shared/projects/types";
import { makeWorktree } from "@shared/foundation/testing/data";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { bucketChats, draftTaskPhase, type BucketContext } from "@/features/chatList/ui/testing";
import type { SavedUngroupedSpot } from "@/features/groups/ui";
import { archiveMatches } from "./archiveFilter";
import { buildBoardModel, type BoardModel } from "./boardModel";
import { boardLayout, DEFAULT_BOARD_VIEW, VIEW_COLUMNS, VIEW_KINDS, VIEW_LANES, type BoardKind, type BoardViewState } from "./layout";

/** 組で回す見え方の項目（描き分けに効くもの。並び順・表示項目・アーカイブの絞り込みは回さない） */
export type BoardComboState = Pick<BoardViewState, "view" | "lanes" | "columns">;

/** 項目ごとの選べる値（layout.ts の値の一覧） */
export const BOARD_VALUES: ValueTable<BoardComboState> = { view: VIEW_KINDS, lanes: VIEW_LANES, columns: VIEW_COLUMNS };

/** そのボードの初めの見え方の、組で回す項目 */
export const boardBase = (kind: BoardKind): BoardComboState => {
  const { view, lanes, columns } = DEFAULT_BOARD_VIEW[kind];
  return { view, lanes, columns };
};

/** 同じ描き分けになる組か（そのボードで選べない値は boardLayout が読み替えるので、読み替えたあとで比べる。関数の keepEmpty は、決める元の値が並ぶので比べなくてよい） */
const sameLayout = (kind: BoardKind) => (a: BoardComboState, b: BoardComboState) =>
  JSON.stringify(boardLayout({ ...DEFAULT_BOARD_VIEW[kind], ...a }, kind)) === JSON.stringify(boardLayout({ ...DEFAULT_BOARD_VIEW[kind], ...b }, kind));

/** 描き分けのすべての組（表示 × レーン × 列の分け方。そのボードで同じ描き分けになる組は除く）。比べる本と不変条件が回す */
export function boardLayoutCombos(kind: BoardKind): Combo<BoardComboState>[] {
  return distinctCombos(crossed(BOARD_VALUES, boardBase(kind), ["view", "lanes", "columns"]), sameLayout(kind));
}

/**
 * snap-all の組: 初めの見え方から 1 項目ずつ変えた組と、No Chat Group の位置の効く組（全プロジェクトのボードのリスト × 列: グループ。
 * プロジェクトのボードのリストでは、列: グループは状態の列で出る）。No Chat Group を覚えた組は boardSnapUngrouped
 */
export function boardSnapCombos(kind: BoardKind): Combo<BoardComboState>[] {
  const base = boardBase(kind);
  const named = kind === "all" ? [namedCombo(BOARD_VALUES, base, { view: "list", columns: "groups" })] : [];
  return distinctCombos([{ name: "base", state: base }, ...eachOneChanged(BOARD_VALUES, base), ...named], sameLayout(kind));
}

/**
 * No Chat Group を覚えた組（プロジェクトのボードのレーン: グループ。ボードの表示は列を状態にする（列: グループのままだと、プロジェクトのボードではレーンに分かれない）。
 * リストはグループの列のまま（リストでは状態の列で出る））。レーンのグループは覚えた位置を見ず、No Chat Group はいつもいちばん下
 */
export const BOARD_SNAP_UNGROUPED: readonly Combo<BoardComboState>[] = [
  namedCombo(BOARD_VALUES, boardBase("project"), { lanes: "group", columns: "state" }),
  namedCombo(BOARD_VALUES, boardBase("project"), { view: "list", lanes: "group" }),
];

// ── ボードのモデルの表のテストのデータ ──

const ARCHIVED_AT = "2026-11-02T00:00:00Z";
/** 回答待ち（承認を待つ依頼がある）チャット */
const PENDING: ReadonlySet<number> = new Set([3]);
const draft = (key: string, projectId: number, patch: Partial<PlacedDraft> = {}): PlacedDraft => ({ key, projectId, text: "", panel: "main", showing: false, pinned: false, ...patch });

/** 下書き（プロジェクト 1 のグループ 4 へ・作成先なし、プロジェクト 2 の作成先なし） */
export const BOARD_DRAFTS: readonly PlacedDraft[] = [draft("d1", 1, { group: 4 }), draft("d2", 1), draft("d3", 2)];

/**
 * チャット: プロジェクト 1（グループ 4・5、作業場所 /wt/a、タスク 1（実装中）・2（完了。レーンは初めは閉じる））と、プロジェクト 2（グループ 7）。
 * アーカイブ済みは 2・6・11・21（グループの中・グループなし・タスクのチャット・プロジェクト 2）
 */
export function boardChats(): Chat[] {
  const task = makeChatTask(1, "direct", { state: "implementing" });
  const doneTask = makeChatTask(2, "direct", { state: "done" });
  return [
    makeChat(1, { group_id: 4, status: "running" }),
    makeChat(2, { group_id: 4, archived_at: ARCHIVED_AT }),
    makeChat(3, { group_id: 5, task }),
    makeChat(4, { worktree_path: "/wt/a", branch: "a", unread: true }),
    makeChat(5, { task: doneTask }),
    makeChat(6, { archived_at: ARCHIVED_AT }),
    makeChat(7, { parent_chat_id: 1, group_id: 4, unread: true }),
    makeChat(8, { status: "failed" }),
    makeChat(11, { group_id: 5, task, archived_at: ARCHIVED_AT }),
    makeChat(20, { project_id: 2, group_id: 7 }),
    makeChat(21, { project_id: 2, archived_at: ARCHIVED_AT }),
  ];
}

/** まとまり分けの店の代わり */
const CONTEXT: BucketContext = {
  pending: PENDING,
  groupsOf: (id) => (id === 1 ? [makeGroup(4, { project_id: 1 }), makeGroup(5, { project_id: 1 })] : id === 2 ? [makeGroup(7, { project_id: 2 })] : []),
  worktreesOf: (id) => [makeWorktree(`/repo/p${id}`, { branch: "main", main: true }), ...(id === 1 ? [makeWorktree("/wt/a", { branch: "a" })] : [])],
  tasksOf: () => [
    { number: 1, name: "タスク1", state: "implementing", state_changed_at: ARCHIVED_AT },
    { number: 2, name: "タスク2", state: "done", state_changed_at: ARCHIVED_AT },
  ],
};

/** フィードの返答（新しい順。チャット 3 は返答がない） */
const feedItem = (chatId: number, minute: number): FeedItem => ({ chat_id: chatId, event_id: chatId * 10, text: `返答${chatId}`, created_at: `2026-11-03T00:${String(minute).padStart(2, "0")}:00Z` });
const FEED_ITEMS: readonly FeedItem[] = [feedItem(4, 50), feedItem(2, 40), feedItem(20, 30), feedItem(1, 20), feedItem(21, 10), feedItem(8, 5)];

/** モデルを作るときのデータの軸（アーカイブの絞り込みと、覚えた No Chat Group の位置（プロジェクト → 位置。なければ覚えていない）） */
export interface BoardData {
  archive: BoardViewState["archive"];
  ungroupedAt: Readonly<Record<number, SavedUngroupedSpot>>;
  /** グループに入っているチャット・下書きだけにする（No Chat Group が空になる） */
  allGrouped?: boolean;
  /** プロジェクトのグループの並びと、全プロジェクトのボードに出すプロジェクト（省くと、グループなしのプロジェクト 1・2） */
  projectGroups?: { layout: ProjectGroupLayout; projects: Project[] };
  /** 決まったチャットに足すチャット（フォルダの見つからない作業場所のチャットなど） */
  more?: readonly Chat[];
  /** 決まった下書きに足す下書き（プロジェクト 1。タスクにつなぐものなど） */
  moreDrafts?: Readonly<Record<string, Partial<PlacedDraft>>>;
}

export const BASE_BOARD_DATA: BoardData = { archive: "all", ungroupedAt: {} };

/** 画面の KanbanContent と同じ手順で、決まったデータからボードのモデルを作る（絞り込み → まとまり分け → モデル） */
export function boardModelOf(kind: BoardKind, state: BoardComboState, data: BoardData = BASE_BOARD_DATA): BoardModel<PlacedDraft> {
  const layout = boardLayout({ ...DEFAULT_BOARD_VIEW[kind], ...state, archive: data.archive }, kind);
  const projectId = kind === "project" ? 1 : undefined;
  const chats = [...boardChats(), ...(data.more ?? [])].filter((c) => archiveMatches(c, data.archive) && (projectId === undefined || c.project_id === projectId) && (!data.allGrouped || c.group_id !== null));
  const moreDrafts = Object.entries(data.moreDrafts ?? {}).map(([key, patch]) => draft(key, 1, patch));
  const drafts = [...BOARD_DRAFTS, ...moreDrafts].filter((d) => (projectId === undefined || d.projectId === projectId) && (!data.allGrouped || d.group !== undefined));
  const projects = kind === "all" ? (data.projectGroups?.projects ?? [makeProject(1), makeProject(2)]) : undefined;
  const buckets = bucketChats(chats, { ...CONTEXT, by: layout.bucketBy, project: projectId, projects, drafts, keepEmpty: layout.keepEmpty });
  return buildBoardModel({
    kind,
    layout,
    projectId,
    buckets,
    drafts,
    draftPhase: (d) => draftTaskPhase(d, CONTEXT),
    feed: layout.feed ? { items: FEED_ITEMS, chats } : null,
    groupBuckets: (list, options) => bucketChats(list, { ...CONTEXT, ...options }),
    groupIds: (id) => CONTEXT.groupsOf?.(id).map((g) => g.id) ?? [],
    savedUngroupedAt: (id) => data.ungroupedAt[id] ?? null,
    projectGroups: data.projectGroups?.layout ?? EMPTY_GROUP_LAYOUT,
  });
}
