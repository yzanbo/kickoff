// ツールパネルのタスクの一覧のまとめ方（受け箱 → 状態ごと）と検索での絞り込み、操作の応答で一覧の値を直す関数
import { compareTasks, LIST_STATE_ORDER, type TaskState } from "@shared/chat/chatTask";
import { matchesWords, taskNumberTexts } from "@shared/tasks/search";
import type { InboxItem, PendingFolder, TaskBoard, TaskSearchResult, TaskSummary } from "@shared/tasks/types";

/** 受け箱の見出し 1 つと、その中の受け箱にある候補 */
export interface InboxHeadingView {
  heading: string;
  items: InboxItem[];
}

export interface InboxView {
  /** 直下の候補（見出しの外。受け箱にあるものだけ） */
  loose: InboxItem[];
  /** 見出し（候補のない見出しも。検索の間は当たった候補のある見出しだけ） */
  headings: InboxHeadingView[];
  /** 済んだ候補・やめた候補（見出しによらず 1 つにまとめる） */
  closed: InboxItem[];
}

export interface StateGroupView {
  state: TaskState;
  tasks: TaskSummary[];
}

export interface BoardView {
  /** 取り込み待ち（一覧のいちばん上。検索の間は番号・名前・フォルダの名前で当たったものだけ） */
  pending: PendingFolder[];
  /** 受け箱（出す候補も見出しもなければ null） */
  inbox: InboxView | null;
  /** 状態のまとまり（LIST_STATE_ORDER の順。タスクのない状態は出さない） */
  groups: StateGroupView[];
}

/**
 * 一覧を取り込み待ち・受け箱・状態のまとまりに分ける（並びはコアの返した順のまま。タスクは compareTasks・候補は名前の順）。
 * hits は検索の結果（null = 絞らない）。絞る間は当たりのない見出しを出さない。取り込み待ちはコアの検索に入らないので、words（探す言葉）でここで絞る
 */
export function boardView(board: TaskBoard, hits: TaskSearchResult | null, words: readonly string[] = []): BoardView {
  const taskHit = (t: TaskSummary) => hits === null || hits.tasks.includes(t.number);
  const inboxHit = (i: InboxItem) => hits === null || hits.inbox.includes(i.path);
  const items = board.inbox.filter(inboxHit);
  const open = items.filter((i) => i.state === "open");
  const headings = board.inbox_headings
    .map((heading) => ({ heading, items: open.filter((i) => i.heading === heading) }))
    .filter((h) => hits === null || h.items.length > 0);
  const inbox: InboxView = { loose: open.filter((i) => i.heading === null), headings, closed: items.filter((i) => i.state !== "open") };
  const hasInbox = inbox.loose.length > 0 || inbox.headings.length > 0 || inbox.closed.length > 0;
  const tasks = board.tasks.filter(taskHit);
  const groups = LIST_STATE_ORDER.map((state) => ({ state, tasks: tasks.filter((t) => t.state === state) })).filter((g) => g.tasks.length > 0);
  const pending = hits === null ? board.pending : board.pending.filter((p) => matchesWords(words, [...taskNumberTexts(p.number), p.name, p.folder]));
  return { pending, inbox: hasInbox ? inbox : null, groups };
}

/** 一覧に出すものがないか（検索の間は当たりがないか） */
export const isEmptyView = (view: BoardView): boolean => view.pending.length === 0 && view.inbox === null && view.groups.length === 0;

/** 操作の応答のタスクを一覧に入れる（同じ番号は置き換え、並びを直す） */
export function withTask(board: TaskBoard, task: TaskSummary): TaskBoard {
  const tasks = [...board.tasks.filter((t) => t.number !== task.number), task].sort(compareTasks);
  return { ...board, exists: true, tasks };
}

/** 消したタスクを一覧から外す */
export function withoutTask(board: TaskBoard, number: number): TaskBoard {
  return board.tasks.some((t) => t.number === number) ? { ...board, tasks: board.tasks.filter((t) => t.number !== number) } : board;
}

/** 操作の応答の候補を一覧に入れる（同じパスは置き換え、新しいものは後ろへ。並びは次に取り直したときにそろう） */
export function withInboxItem(board: TaskBoard, item: InboxItem): TaskBoard {
  const at = board.inbox.findIndex((i) => i.path === item.path);
  const inbox = at < 0 ? [...board.inbox, item] : board.inbox.map((i, k) => (k === at ? item : i));
  const headings = item.heading !== null && !board.inbox_headings.includes(item.heading) ? [...board.inbox_headings, item.heading] : board.inbox_headings;
  return { ...board, exists: true, inbox, inbox_headings: headings };
}

/** タスクにした・ゴミ箱に入れた候補を一覧から外す（見出しは残す） */
export function withoutInboxItem(board: TaskBoard, path: string): TaskBoard {
  return board.inbox.some((i) => i.path === path) ? { ...board, inbox: board.inbox.filter((i) => i.path !== path) } : board;
}
