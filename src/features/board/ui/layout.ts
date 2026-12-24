import type { BucketBy, BucketHead } from "@/features/chatList/ui";
import { hiddenCardFields, type CardField } from "./cardFields";
import { DEFAULT_CHAT_SORT, parseChatSort, type ChatSort } from "./chatSort";

// ボードの見え方（全プロジェクトのボード・プロジェクトのボードで 1 つずつ覚える組）と、そこから列・レーンの分け方を決める純粋な関数。
// 保存は storage.ts の layoutAll・layoutProject、読み書きは BoardContext.tsx の useBoardViewSetting

/** all = 全プロジェクトのボード / project = プロジェクトのボード（すべてのプロジェクトで共通） */
export type BoardKind = "all" | "project";

/** 表示（feed は全プロジェクトのボードだけ） */
export const VIEW_KINDS = ["board", "list", "feed"] as const;
/** レーンの分け方（none = 分けない / task = つないだタスク） */
export const VIEW_LANES = ["none", "group", "worktree", "project", "task"] as const;
/** 列の分け方（groupsState = グループ×状態。グループの列の中を状態で小分け / taskState = つないだタスクの状態） */
export const VIEW_COLUMNS = ["state", "groups", "groupsState", "none", "taskState"] as const;
export const VIEW_ARCHIVES = ["all", "active", "archived"] as const;

export type BoardLane = Exclude<(typeof VIEW_LANES)[number], "none">;

/**
 * ボードの見え方（保存したビューにも入れる。保存の形 Record<string, unknown> に入れられるよう type で書く）。
 * 項目を足すときは、前に保存したビューにはないので、ないときの値（DEFAULT_BOARD_VIEW と同じ値）を読み方に書く。足すときに直す所は `docs/chat-lists.md`
 */
export type BoardViewState = {
  view: (typeof VIEW_KINDS)[number];
  lanes: (typeof VIEW_LANES)[number];
  columns: (typeof VIEW_COLUMNS)[number];
  sort: ChatSort;
  /** アーカイブでの絞り込み（サイドバー・パネルのタブのアーカイブを出すかとは連動しない） */
  archive: (typeof VIEW_ARCHIVES)[number];
  /** 表示項目で隠している項目（初めからあるビューは持たず、そのときは当てても表示項目を変えない） */
  cardHidden?: CardField[];
};
/** いまの見え方（表示項目もいつも持つ） */
export type BoardLayoutState = Required<BoardViewState>;

/** 初めに隠す表示項目（状態・プロジェクト・モデル・最終更新だけを出す。メニューの「既定に戻す」もこの値） */
export const DEFAULT_CARD_HIDDEN: readonly CardField[] = ["group", "worktree", "pending", "turns", "cost", "context", "created"];

/** 覚えていないときの見え方（初めからあるビューの先頭と同じ） */
export const DEFAULT_BOARD_VIEW: Record<BoardKind, BoardLayoutState> = {
  all: { view: "board", lanes: "project", columns: "groups", sort: DEFAULT_CHAT_SORT, archive: "active", cardHidden: [...DEFAULT_CARD_HIDDEN] },
  project: { view: "board", lanes: "none", columns: "groups", sort: DEFAULT_CHAT_SORT, archive: "active", cardHidden: [...DEFAULT_CARD_HIDDEN] },
};

/** ボードで選べるレーンの分け方（ボタンの並び。グループ・タスクはプロジェクトのボード、プロジェクトは全プロジェクトのボードだけ） */
export const LANES_OF: Record<BoardKind, readonly BoardLane[]> = { all: ["project", "worktree"], project: ["group", "worktree", "task"] };

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T);

/** 保存した見え方を読む（合わない項目があれば undefined。そのビューは画面に出さない。保存には残る） */
export function parseViewState(value: unknown): BoardViewState | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const sort = parseChatSort(v.sort);
  if (!oneOf(VIEW_KINDS, v.view) || !oneOf(VIEW_LANES, v.lanes) || !oneOf(VIEW_COLUMNS, v.columns) || !oneOf(VIEW_ARCHIVES, v.archive) || !sort) return undefined;
  if (v.cardHidden !== undefined && !Array.isArray(v.cardHidden)) return undefined;
  return {
    view: v.view,
    lanes: v.lanes,
    columns: v.columns,
    sort,
    archive: v.archive,
    // 知らない項目の名前（消した項目）は読まない
    ...(Array.isArray(v.cardHidden) ? { cardHidden: [...hiddenCardFields(v.cardHidden.filter((x): x is string => typeof x === "string"))] } : {}),
  };
}

/** 覚えたいまの見え方を読む（読めなければ初めの見え方） */
export function parseLayout(value: unknown, kind: BoardKind): BoardLayoutState {
  const state = parseViewState(value);
  return state ? { ...state, cardHidden: state.cardHidden ?? [...DEFAULT_CARD_HIDDEN] } : DEFAULT_BOARD_VIEW[kind];
}

/**
 * ビューを当てたときのいまの見え方。そのボードで選べないレーンの分け方はレーンだけそのまま、表示項目を持たないビューは表示項目をそのまま、
 * プロジェクトのボードではフィードを当てない（表示だけそのまま）
 */
export function applyView(current: BoardLayoutState, view: BoardViewState, kind: BoardKind): BoardLayoutState {
  const lanes = view.lanes === "none" || LANES_OF[kind].includes(view.lanes) ? view.lanes : current.lanes;
  return { ...view, view: view.view === "feed" && kind !== "all" ? current.view : view.view, lanes, cardHidden: view.cardHidden ?? current.cardHidden };
}

/** 状態の列・タスクの状態の列は、チャットがなくてもすべて出す（レーン・グループはチャットか下書きのあるものだけ） */
const keepColumns = (head: BucketHead) => head.kind === "status" || head.kind === "taskPhase";
/** レーン: グループ（プロジェクトのボード）では、グループと No Chat Group のレーンをチャットがなくても出す（カードを落としてそのグループへ移す・グループから外せるように） */
const keepColumnsAndGroups = (head: BucketHead) => keepColumns(head) || head.kind === "group" || head.kind === "ungrouped";
/** レーン: タスクでは、閉じていないタスクとタスクなしのレーンもチャットがなくても出す（カードを落としてつなぐ・外せるように） */
const keepColumnsAndTasks = (head: BucketHead) => keepColumns(head) || head.kind === "task" || head.kind === "untasked";

/** 列・レーンの決まり（見え方とボードの種類から、描き分けに要るものを決める） */
export function boardLayout(state: BoardViewState, kind: BoardKind) {
  const all = kind === "all";
  const feed = all && state.view === "feed";
  /** ボード / リスト（フィードのときはボード。描かない） */
  const view: "board" | "list" = state.view === "list" ? "list" : "board";
  // そのボードで選べないレーンの分け方を覚えていたら、そのボードの初めのレーン
  const split = state.lanes !== "none";
  const lanes: BoardLane = state.lanes !== "none" && LANES_OF[kind].includes(state.lanes) ? state.lanes : all ? "project" : "worktree";
  const groupColumns = state.columns === "groups" || state.columns === "groupsState";
  // タスクの状態の列は、どちらのボード・表示でも選べる（カードを落としても状態は変わらない）
  const taskColumns = state.columns === "taskState";
  // グループの列は、全プロジェクトのボードではレーンがプロジェクトのときだけ（グループはプロジェクトごとのもの）、プロジェクトのボードではボードのときだけ
  // （リストではレーンの「グループ」と同じ見た目になる）。選べないときに覚えた「グループ」は状態の列で出し、選べる形に戻すとグループに戻る
  const groupsAvailable = all ? split && lanes === "project" : view !== "list";
  const byGroup = groupsAvailable && groupColumns;
  const flat = state.columns === "none";
  // 列と同じ分け方になるレーンは選べない（プロジェクトのボードのグループの列ならグループ、タスクの状態の列ならタスク）。覚えたレーンはそのままで、分けない形で出す
  const sameAsColumns = (lane: BoardLane) => (byGroup && !all && lane === "group") || (taskColumns && lane === "task");
  const laneSplit = split && !sameAsColumns(lanes);
  // プロジェクトのボードのレーン: グループでは、カードを別のグループのレーンへドラッグしてグループを移す。タスクでは、タスクのレーンへドラッグしてつなぐ
  const groupLanes = !all && laneSplit && lanes === "group";
  const taskLanes = !all && laneSplit && lanes === "task";
  // 列: AI の状態（作業中・回答待ち…）か、つないだタスクの状態
  const columnBy: BucketBy = taskColumns ? "taskState" : "status";
  // グループの列は、全プロジェクトのボードではプロジェクトのレーンの中でそのプロジェクトのグループに分ける。プロジェクトのボードではレーンごとか、まとめて 1 つにして中をグループの列に
  const bucketBy: BucketBy | BucketBy[] = byGroup ? (all ? "project" : laneSplit ? [lanes] : []) : flat ? (laneSplit ? [lanes] : []) : laneSplit ? [lanes, columnBy] : columnBy;
  return {
    feed,
    view,
    lanes,
    laneSplit,
    /** レーンの切り替えに出す値（分けていなければ none）と選択肢 */
    laneValue: laneSplit ? lanes : ("none" as const),
    laneChoices: LANES_OF[kind].filter((o) => !sameAsColumns(o)),
    groupsAvailable,
    byGroup,
    /** グループの列の中を状態で小分けにする */
    byState: byGroup && state.columns === "groupsState",
    flat,
    /** 列をつないだタスクの状態で分ける */
    taskColumns,
    /** アーカイブ済みだけに絞っている（レーンの見出しの数に、アーカイブ済みを数える） */
    archivedOnly: state.archive === "archived",
    groupLanes,
    taskLanes,
    bucketBy,
    // グループの列では、チャットのないプロジェクトのレーンも出す（ほかのプロジェクトのチャットを落としてそのグループへ移せるように）
    keepEmpty: byGroup ? true : groupLanes ? keepColumnsAndGroups : taskLanes ? keepColumnsAndTasks : keepColumns,
  };
}
export type BoardLayout = ReturnType<typeof boardLayout>;

/** 列の分け方のボタン（グループ・状態・タスクの状態） */
export type ColumnToggle = "groups" | "state" | "taskState";

/**
 * 列の分け方の「グループ」「状態」「タスクの状態」のボタンを押したときの次の値（5 つの値をオン・オフに読み替える）。
 * groups は「グループ」を出しているか（出さないときに覚えた「グループ」は状態をオンにした形で見せる）。
 * タスクの状態は、グループ・状態と一緒には分けないので、押した方に切り替える（タスクの状態を消すと分けない）
 */
export function toggleColumns(columns: BoardViewState["columns"], groups: boolean, key: ColumnToggle): BoardViewState["columns"] {
  const on = columnsOn(columns, groups);
  if (key === "taskState") return on.taskState ? "none" : "taskState";
  const next = key === "groups" ? { groups: !on.groups, state: on.state } : { groups: on.groups, state: !on.state };
  return next.groups ? (next.state ? "groupsState" : "groups") : next.state ? "state" : "none";
}

/** 列の分け方のボタンのオン・オフ */
export function columnsOn(columns: BoardViewState["columns"], groups: boolean) {
  const taskState = columns === "taskState";
  const groupOn = groups && (columns === "groups" || columns === "groupsState");
  return { groups: groupOn, state: groupOn ? columns === "groupsState" : columns !== "none" && !taskState, taskState };
}
