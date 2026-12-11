// ツールパネルのタスクの一覧のまとめ方（タスク候補 → 状態ごと）と検索での絞り込み、操作の応答で一覧の値を直す関数
import { compareTasks, LIST_STATE_ORDER, type TaskState } from "@shared/chat/chatTask";
import { matchesWords, taskNumberTexts } from "@shared/tasks/search";
import type { CandidateItem, PendingFolder, TaskBoard, TaskSearchResult, TaskSummary } from "@shared/tasks/types";

/** タスク候補の見出し 1 つと、その中のまだ完了・取消にしていない候補 */
export interface CandidateHeadingView {
  heading: string;
  items: CandidateItem[];
}

export interface CandidateView {
  /** 直下の候補（見出しの外。タスク候補にあるものだけ） */
  loose: CandidateItem[];
  /** 見出し（候補のない見出しも。検索の間は当たった候補のある見出しだけ） */
  headings: CandidateHeadingView[];
  /** 済んだ候補・やめた候補（見出しによらず 1 つにまとめる） */
  closed: CandidateItem[];
}

export interface StateGroupView {
  state: TaskState;
  tasks: TaskSummary[];
}

export interface BoardView {
  /** 取り込み待ち（一覧のいちばん上。検索の間は番号・名前・フォルダの名前で当たったものだけ） */
  pending: PendingFolder[];
  /** タスク候補（出す候補も見出しもなければ null） */
  candidates: CandidateView | null;
  /** 状態のまとまり（LIST_STATE_ORDER の順。タスクのない状態は出さない） */
  groups: StateGroupView[];
}

/**
 * 一覧を取り込み待ち・タスク候補・状態のまとまりに分ける（並びはコアの返した順のまま。タスクは compareTasks・候補は名前の順）。
 * hits は検索の結果（null = 絞らない）。絞る間は当たりのない見出しを出さない。取り込み待ちはコアの検索に入らないので、words（探す言葉）でここで絞る
 */
export function boardView(board: TaskBoard, hits: TaskSearchResult | null, words: readonly string[] = []): BoardView {
  const taskHit = (t: TaskSummary) => hits === null || hits.tasks.includes(t.number);
  const candidateHit = (i: CandidateItem) => hits === null || hits.candidates.includes(i.path);
  const items = board.candidates.filter(candidateHit);
  const open = items.filter((i) => i.state === "open");
  const headings = board.candidate_headings
    .map((heading) => ({ heading, items: open.filter((i) => i.heading === heading) }))
    .filter((h) => hits === null || h.items.length > 0);
  const candidates: CandidateView = { loose: open.filter((i) => i.heading === null), headings, closed: items.filter((i) => i.state !== "open") };
  const hasCandidate = candidates.loose.length > 0 || candidates.headings.length > 0 || candidates.closed.length > 0;
  const tasks = board.tasks.filter(taskHit);
  const groups = LIST_STATE_ORDER.map((state) => ({ state, tasks: tasks.filter((t) => t.state === state) })).filter((g) => g.tasks.length > 0);
  const pending = hits === null ? board.pending : board.pending.filter((p) => matchesWords(words, [...taskNumberTexts(p.number), p.name, p.folder]));
  return { pending, candidates: hasCandidate ? candidates : null, groups };
}

/** 一覧に出すものがないか（検索の間は当たりがないか） */
export const isEmptyView = (view: BoardView): boolean => view.pending.length === 0 && view.candidates === null && view.groups.length === 0;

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
export function withCandidateItem(board: TaskBoard, item: CandidateItem): TaskBoard {
  const at = board.candidates.findIndex((i) => i.path === item.path);
  const candidates = at < 0 ? [...board.candidates, item] : board.candidates.map((i, k) => (k === at ? item : i));
  const headings = item.heading !== null && !board.candidate_headings.includes(item.heading) ? [...board.candidate_headings, item.heading] : board.candidate_headings;
  return { ...board, exists: true, candidates, candidate_headings: headings };
}

/** タスクにした・ゴミ箱に入れた候補を一覧から外す（見出しは残す） */
export function withoutCandidateItem(board: TaskBoard, path: string): TaskBoard {
  return board.candidates.some((i) => i.path === path) ? { ...board, candidates: board.candidates.filter((i) => i.path !== path) } : board;
}
