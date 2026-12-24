// ツールパネルのタスクの一覧のまとめ方（取り込み待ち・タスクの大グループと状態ごと・タスク候補）と検索での絞り込み、操作の応答で一覧の値を直す関数
import { compareTasks, statesOfPhase, TASK_PHASES, type TaskPhase, type TaskState } from "@shared/chat/chatTask";
import { matchesWords, taskNumberTexts } from "@shared/tasks/search";
import type { CandidateItem, PendingFolder, TaskBoard, TaskSearchResult, TaskSummary } from "@shared/tasks/types";

/** タスク候補の見出し（タスク候補の中のフォルダ。画面では「フォルダ」と呼ぶ）1 つと、その中のまだ完了・取消にしていない候補 */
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

/** 大グループのまとまり（中の状態は流れの順。完了・取消は状態が 1 つなので、一覧では状態の小見出しを出さずに行を直に並べる） */
export interface PhaseGroupView {
  phase: TaskPhase;
  /** タスクのある状態だけ（運んでいる間に出す空の状態は phaseGroupsFor が足す） */
  states: StateGroupView[];
}

export interface BoardView {
  /** 取り込み待ち（「タスク」のいちばん上。検索の間は番号・名前・フォルダの名前で当たったものだけ） */
  pending: PendingFolder[];
  /** タスク候補（null は検索の間に当たりがないときだけ） */
  candidates: CandidateView | null;
  /** 大グループのまとまり（流れの順 TASK_PHASES。タスクのない大グループは出さない） */
  phases: PhaseGroupView[];
}

/** タスク候補に出すもの（候補・フォルダ）があるか */
export const hasCandidate = (c: CandidateView): boolean => c.loose.length > 0 || c.headings.length > 0 || c.closed.length > 0;

/**
 * 一覧を取り込み待ち・タスク候補・タスクの大グループと状態のまとまりに分ける（並びはコアの返した順のまま。タスクは compareTasks・候補は名前の順）。
 * hits は検索の結果（null = 絞らない）。絞る間は当たりのないフォルダ・タスク候補を出さない。取り込み待ちはコアの検索に入らないので、words（探す言葉）でここで絞る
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
  const tasks = board.tasks.filter(taskHit);
  const phases = TASK_PHASES.map((phase) => ({
    phase,
    states: statesOfPhase(phase)
      .map((state) => ({ state, tasks: tasks.filter((t) => t.state === state) }))
      .filter((g) => g.tasks.length > 0),
  })).filter((p) => p.states.length > 0);
  const pending = hits === null ? board.pending : board.pending.filter((p) => matchesWords(words, [...taskNumberTexts(p.number), p.name, p.folder]));
  return { pending, candidates: hits === null || hasCandidate(candidates) ? candidates : null, phases };
}

/** 検索の当たりがないか */
export const isEmptyView = (view: BoardView): boolean => view.pending.length === 0 && (view.candidates === null || !hasCandidate(view.candidates)) && view.phases.length === 0;

/** 大グループの中のタスクの数（見出しの件数） */
export const phaseTaskCount = (phase: PhaseGroupView): number => phase.states.reduce((n, g) => n + g.tasks.length, 0);

/** タブと検索の見出しの件数（タスクは完了・取消も、候補は完了・取消にしていないものだけ） */
export const taskCount = (view: BoardView): number => view.phases.reduce((n, p) => n + phaseTaskCount(p), 0);
export const candidateCount = ({ candidates: c }: BoardView): number => (c ? c.loose.length + c.headings.reduce((n, h) => n + h.items.length, 0) : 0);

/** 大グループのまとまりがはじめに開いているか（たまっていく完了・取消は畳む。状態の小見出しは、はじめ開く） */
export const phaseOpenByDefault = (phase: TaskPhase): boolean => phase !== "done" && phase !== "cancelled";

/** フォルダ（見出し）の中のタスク候補の数（入れ子のフォルダの中と、完了・取消も数える。フォルダを消す確かめに出す） */
export const candidatesInFolder = (board: TaskBoard, heading: string): number =>
  board.candidates.filter((i) => i.heading !== null && (i.heading === heading || i.heading.startsWith(`${heading}/`))).length;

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

/** タスク化した・ゴミ箱に入れた候補を一覧から外す（見出しは残す） */
export function withoutCandidateItem(board: TaskBoard, path: string): TaskBoard {
  return board.candidates.some((i) => i.path === path) ? { ...board, candidates: board.candidates.filter((i) => i.path !== path) } : board;
}
