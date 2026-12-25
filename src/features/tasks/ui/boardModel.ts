// ツールパネルのタスクの一覧のまとめ方（取り込み待ち・タスクの大グループと状態ごと・タスク候補）と検索での絞り込み、操作の応答で一覧の値を直す関数
import { compareTasks, statesOfPhase, TASK_PHASES, type TaskPhase, type TaskState } from "@shared/chat/chatTask";
import { ancestorsOf, buildPathTree, isUnder, parentPath, remapPrefix, type PathTreeNode } from "@shared/foundation/path";
import { candidateItemName, isCandidateFile } from "@shared/tasks/names";
import { matchesWords, taskNumberTexts } from "@shared/tasks/search";
import type { CandidateItem, PendingFolder, TaskBoard, TaskSearchResult, TaskSummary } from "@shared/tasks/types";

/** 1 つの階層の中身（フォルダが先・名前の順。候補はまだ完了・取消にしていないものだけ） */
interface CandidateLevel {
  folders: CandidateFolderView[];
  items: CandidateItem[];
}

/** タスク候補の中のフォルダ（コードでは見出し heading）1 つと、その中 */
export interface CandidateFolderView extends CandidateLevel {
  /** タスク候補のフォルダからの相対（「a/b」） */
  heading: string;
  /** 最後の 1 つの名前（一覧に出す） */
  name: string;
  /** 中の候補の数（中のフォルダの分も） */
  count: number;
}

/** タスク候補の一覧（直下の中身。空のフォルダも入れる。検索の間は当たった候補と、その親のフォルダだけ） */
export interface CandidateView extends CandidateLevel {
  /** 済んだ候補・やめた候補（フォルダによらず 1 つにまとめる。並びはフォルダの木の上から順） */
  closed: CandidateItem[];
}

export interface StateGroupView {
  state: TaskState;
  tasks: TaskSummary[];
}

/** 大グループのまとまり（中の状態は流れの順。完了・取消は状態が 1 つなので、一覧では状態の小見出しを出さずに行を直に並べる） */
export interface PhaseGroupView {
  phase: TaskPhase;
  /** タスクのある状態だけ（一覧に出す空の状態は phaseGroupsFor が足す） */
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
export const hasCandidate = (c: CandidateView): boolean => c.items.length > 0 || c.folders.length > 0 || c.closed.length > 0;

/** フォルダの候補の数の合計（中のフォルダの分はそれぞれの count に入っている） */
const folderCount = (folders: readonly CandidateFolderView[]): number => folders.reduce((n, f) => n + f.count, 0);

/** 候補の一覧を木にする（headings は空でも出すフォルダ。途中のフォルダは buildPathTree が補う） */
const candidateTree = (items: readonly CandidateItem[], headings: readonly string[]): PathTreeNode[] =>
  buildPathTree([...headings.map((path) => ({ path, dir: true })), ...items.map((i) => ({ path: i.path, dir: false }))]);

function candidateLevel(nodes: readonly PathTreeNode[], byPath: ReadonlyMap<string, CandidateItem>): CandidateLevel {
  const level: CandidateLevel = { folders: [], items: [] };
  for (const node of nodes) {
    if (node.dir) {
      const inner = candidateLevel(node.children, byPath);
      level.folders.push({ ...inner, heading: node.path, name: node.name, count: inner.items.length + folderCount(inner.folders) });
    } else {
      const item = byPath.get(node.path);
      if (item) level.items.push(item);
    }
  }
  return level;
}

/** 1 つの階層から下の候補（一覧の上から順） */
const itemsBelow = (level: CandidateLevel): CandidateItem[] => [...level.folders.flatMap(itemsBelow), ...level.items];

/** 一覧に出している候補のすべて（済んだ候補・やめた候補も） */
export const allCandidates = (c: CandidateView): CandidateItem[] => [...itemsBelow(c), ...c.closed];

/**
 * 一覧を取り込み待ち・タスク候補・タスクの大グループと状態のまとまりに分ける（タスクの並びはコアの返した順のまま = compareTasks。候補はここで木にして並べる）。
 * hits は検索の結果（null = 絞らない）。絞る間は当たりのないフォルダ・タスク候補を出さない。取り込み待ちはコアの検索に入らないので、words（探す言葉）でここで絞る
 */
export function boardView(board: TaskBoard, hits: TaskSearchResult | null, words: readonly string[] = []): BoardView {
  const taskHit = (t: TaskSummary) => hits === null || hits.tasks.includes(t.number);
  const candidateHit = (i: CandidateItem) => hits === null || hits.candidates.includes(i.path);
  const items = board.candidates.filter(candidateHit);
  const byPath = new Map(items.map((i) => [i.path, i]));
  const levelOf = (open: boolean, headings: readonly string[]) => candidateLevel(candidateTree(items.filter((i) => (i.state === "open") === open), headings), byPath);
  const candidates: CandidateView = { ...levelOf(true, hits === null ? board.candidate_headings : []), closed: itemsBelow(levelOf(false, [])) };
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
export const candidateCount = ({ candidates: c }: BoardView): number => (c ? c.items.length + folderCount(c.folders) : 0);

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

/** フォルダを、途中のフォルダと一緒に足す（コアの一覧と同じ形。開閉の覚えのキーは candidate_headings から作るので、途中が抜けると、閉じたことを読めない）。みなあれば同じ値 */
function withHeading(headings: string[], heading: string): string[] {
  const added = [...ancestorsOf(heading), heading].filter((h) => !headings.includes(h));
  return added.length > 0 ? [...headings, ...added] : headings;
}

/** 作ったフォルダを一覧に入れる（もうあれば同じ値） */
export function withCandidateFolder(board: TaskBoard, heading: string): TaskBoard {
  const candidate_headings = withHeading(board.candidate_headings, heading);
  return candidate_headings === board.candidate_headings ? board : { ...board, exists: true, candidate_headings };
}

/** from から to へ動いたあとの候補（関係なければ同じ値） */
export function movedCandidate(item: CandidateItem, from: string, to: string): CandidateItem {
  const path = remapPrefix(item.path, from, to);
  return path === item.path ? item : { ...item, path, heading: parentPath(path), name: candidateItemName(path) };
}

/** 操作の応答の候補を一覧に入れる（同じパスは置き換え、新しいものは後ろへ。並びは描くときの木が決める） */
export function withCandidateItem(board: TaskBoard, item: CandidateItem): TaskBoard {
  const at = board.candidates.findIndex((i) => i.path === item.path);
  const candidates = at < 0 ? [...board.candidates, item] : board.candidates.map((i, k) => (k === at ? item : i));
  return { ...board, exists: true, candidates, candidate_headings: item.heading === null ? board.candidate_headings : withHeading(board.candidate_headings, item.heading) };
}

/**
 * 候補 1 件かフォルダ（中のものごと）が from から to へ動いた一覧にする（to が null なら外す）。関係なければ同じ値。読み込み中の応答と、操作の応答・知らせの両方で
 * 重ねて当てられるので、2 回当てても同じ結果にする: 行き先がもう一覧にあれば、付け替えは済んでいる（前のパスの行が残っていれば、同じ仮の名前であとから作ったもの）
 */
export function withMovedCandidates(board: TaskBoard, from: string, to: string | null): TaskBoard {
  const { candidates, candidate_headings: headings } = board;
  if (from === "" || !(candidates.some((i) => isUnder(i.path, from)) || headings.some((h) => isUnder(h, from)))) return board;
  if (to === null) return { ...board, candidates: candidates.filter((i) => !isUnder(i.path, from)), candidate_headings: headings.filter((h) => !isUnder(h, from)) };
  if (candidates.some((i) => i.path === to) || headings.includes(to)) return board;
  const moved = candidates.map((i) => movedCandidate(i, from, to));
  const parent = parentPath(to);
  const renamed = headings.map((h) => remapPrefix(h, from, to));
  // .md でなくなったものは候補でない（ノートの一覧で拡張子を変えたとき）
  return { ...board, candidates: moved.filter((i) => isCandidateFile(i.path)), candidate_headings: parent === null ? renamed : withHeading(renamed, parent) };
}

/** タスク化した・ゴミ箱に入れた候補を一覧から外す（見出しは残す） */
export function withoutCandidateItem(board: TaskBoard, path: string): TaskBoard {
  return board.candidates.some((i) => i.path === path) ? { ...board, candidates: board.candidates.filter((i) => i.path !== path) } : board;
}
