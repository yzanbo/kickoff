// タスクの状態の一覧と番号の表示・チャットに添えるタスク（チャットにタスクを添えるので、チャットの取り決めに置く。
// チャットの取り決めは上の機能の取り決めを読めないため。@shared/tasks もここから読む）
import type { ChatTaskProgress } from "./chatProgress";
import type { ChatTaskWait } from "./chatWaits";

/**
 * タスクの状態（流れの順。大グループ TASK_PHASES の順に、仕様 5 つ・設計 2 つ・実装 3 つ・レビュー 6 つ・完了確認・完了・取消）。
 * どの状態からどの状態へも移せる（決まりは @shared/tasks/flow）。タスクの一覧の状態のまとまり・ボードの列・タスク別の見出し・サイドバーのタスクの状態別の見出しもこの順に並べる
 */
export const TASK_STATES = [
  "spec_writing",
  "spec_reviewing",
  "spec_review_checking",
  "spec_review_fixing",
  "spec_review_fixed",
  "design_writing",
  "design_checking",
  "impl_waiting",
  "impl_step_writing",
  "implementing",
  "impl_review_waiting",
  "impl_reviewing",
  "impl_review_checking",
  "impl_review_fix_step_writing",
  "impl_review_fixing",
  "impl_review_fixed",
  "done_checking",
  "done",
  "cancelled",
] as const;
export type TaskState = (typeof TASK_STATES)[number];
/** 状態の名前（「レビュー確認」は人が指摘を読んで直すものを選ぶ状態、「設計確認」は人が設計書を読んで実行するかを決める状態、「完了確認」は人が結果を確かめて完了にする状態。コードの checking は、ステップの「確定」と分けるため） */
export const TASK_STATE_LABELS: Record<TaskState, string> = {
  spec_writing: "仕様作成",
  spec_reviewing: "仕様レビュー中",
  spec_review_checking: "仕様レビュー確認",
  spec_review_fixing: "仕様レビュー修正中",
  spec_review_fixed: "仕様レビュー修正済み",
  design_writing: "設計中",
  design_checking: "設計確認",
  impl_waiting: "実装待ち",
  impl_step_writing: "実装ステップ作成",
  implementing: "実装中",
  impl_review_waiting: "実装後レビュー待ち",
  impl_reviewing: "実装後レビュー中",
  impl_review_checking: "実装後レビュー確認",
  impl_review_fix_step_writing: "実装後レビュー修正ステップ作成",
  impl_review_fixing: "実装後レビュー修正中",
  impl_review_fixed: "実装後レビュー修正済み",
  done_checking: "完了確認",
  done: "完了",
  cancelled: "取消",
};

/**
 * 状態のチップとバッジに省かずに出す名前の文字数。これより長い名前は末尾を「…」にする（いまは「実装後レビュー修正ステップ作成」だけ）。
 * 省いても「実装後レビュー修正中」「実装後レビュー修正済み」と見分けられる長さ
 */
const STATE_LABEL_FIT = 11;

/**
 * 状態のチップとバッジに出す名前（長い名前の省き方を、チャットの名前の横・タブ・一覧・ノートの一覧・スマホで同じにする。幅の狭い所で名前を
 * 押し出さないため）。省いたときの全文は、使う所で乗せた文に出す
 */
export const shortTaskStateLabel = (label: string): string => (label.length > STATE_LABEL_FIT ? `${label.slice(0, STATE_LABEL_FIT - 1)}…` : label);

/**
 * 状態の大グループ（タスクの一覧の見出し・ボードの列・状態のメニューの小見出しと、直す指摘の範囲の分け方）。
 * コードの名前を phase にするのは、チャットの「グループ」（group）とぶつからないため
 */
export const TASK_PHASES = ["spec", "design", "impl", "review", "done_checking", "done", "cancelled"] as const;
export type TaskPhase = (typeof TASK_PHASES)[number];
/** 大グループの名前（「レビュー」は実装後レビューの大グループ。中の状態の名前で実装のレビューだと分かる） */
export const TASK_PHASE_LABELS: Record<TaskPhase, string> = { spec: "仕様", design: "設計", impl: "実装", review: "レビュー", done_checking: "完了確認", done: "完了", cancelled: "取消" };
const STATE_PHASES: Record<TaskState, TaskPhase> = {
  spec_writing: "spec",
  spec_reviewing: "spec",
  spec_review_checking: "spec",
  spec_review_fixing: "spec",
  spec_review_fixed: "spec",
  design_writing: "design",
  design_checking: "design",
  impl_waiting: "impl",
  impl_step_writing: "impl",
  implementing: "impl",
  impl_review_waiting: "review",
  impl_reviewing: "review",
  impl_review_checking: "review",
  impl_review_fix_step_writing: "review",
  impl_review_fixing: "review",
  impl_review_fixed: "review",
  done_checking: "done_checking",
  done: "done",
  cancelled: "cancelled",
};
/** 状態の大グループ */
export const taskPhaseOf = (state: TaskState): TaskPhase => STATE_PHASES[state];
/** 大グループの中の状態（流れの順） */
export const statesOfPhase = (phase: TaskPhase): TaskState[] => TASK_STATES.filter((state) => STATE_PHASES[state] === phase);
/** 大グループの下に状態の小見出しを出すか（タスクの一覧・状態のメニュー。完了確認・完了・取消は状態が 1 つなので、大グループの見出しの下に行・項目を直に並べる） */
export const hasStateHeads = (phase: TaskPhase): boolean => statesOfPhase(phase).length > 1;

/**
 * 誰の番（状態のチップの色。パソコンとスマホで同じ）。both = 人と AI で考える（紫）・human = 人の番（黄）・ai = AI が作業する（青）・
 * done = 完了（緑）・cancelled = 取消（灰）
 */
export const TASK_TURNS = ["both", "human", "ai", "done", "cancelled"] as const;
export type TaskTurn = (typeof TASK_TURNS)[number];
const STATE_TURNS: Record<TaskState, TaskTurn> = {
  spec_writing: "both",
  spec_reviewing: "ai",
  spec_review_checking: "human",
  spec_review_fixing: "ai",
  spec_review_fixed: "human",
  design_writing: "ai",
  design_checking: "human",
  impl_waiting: "human",
  impl_step_writing: "ai",
  implementing: "ai",
  impl_review_waiting: "human",
  impl_reviewing: "ai",
  impl_review_checking: "human",
  impl_review_fix_step_writing: "ai",
  impl_review_fixing: "ai",
  impl_review_fixed: "human",
  done_checking: "human",
  done: "done",
  cancelled: "cancelled",
};
/** 状態の誰の番 */
export const taskTurnOf = (state: TaskState): TaskTurn => STATE_TURNS[state];
/** AI の番（青）の状態か（AI が作業している状態。人はメニュー・ドラッグでは入れず、AI に頼んだときだけ入る） */
export const isAiTurnState = (state: TaskState): boolean => STATE_TURNS[state] === "ai";

/** はじめから畳む状態（完了・取消） */
export const isClosedState = (state: TaskState): boolean => state === "done" || state === "cancelled";

/** 並べるのに要る項目（タスクの一覧の行・チャットに添えるタスクのどちらでも並べる） */
interface SortableTask {
  number: number;
  state: TaskState;
  state_changed_at: string;
}

/**
 * タスクの一覧の並び（状態のまとまりは流れの順。中は、完了・取消は完了・取消になった日の新しい順、ほかは番号の小さい順）。
 * タスクの一覧・ボードのタスクのレーン・タブのタスク別の見出しで同じ並びにする
 */
export function compareTasks(a: SortableTask, b: SortableTask): number {
  const byState = TASK_STATES.indexOf(a.state) - TASK_STATES.indexOf(b.state);
  if (byState !== 0) return byState;
  if (isClosedState(a.state)) return b.state_changed_at.localeCompare(a.state_changed_at) || a.number - b.number;
  return a.number - b.number;
}

/** タスクにつながっていないチャットのまとまりの名前（ボードの列・レーン、サイドバーのタスクの状態別とタブのタスク別の見出し） */
export const NO_TASK_LABEL = "タスクなし";

/** タスクの番号の表示（4 桁にそろえ、超えたらそのまま。10000 は 9999 の次） */
export const formatTaskNumber = (n: number): string => String(n).padStart(4, "0");

/**
 * ほかのプロジェクトと区別が要る所（全プロジェクトの画面・⌘K・共通のチャット）の番号: 前にプロジェクトの名前を付ける（「kickoff 0063」「共通 0001」）。
 * project が null・空なら番号だけ（そのタスクのプロジェクトの中の画面）
 */
export const taskNumberLabel = (number: number, project: string | null): string => (project ? `${project} ${formatTaskNumber(number)}` : formatTaskNumber(number));

/** タスクの呼び名「0063 名前」（確かめの題・まとまりの見出し・選ぶ一覧・AI への文で同じ形。プロジェクトの名前は付けない） */
export const taskTitle = (task: { number: number; name: string }): string => `${formatTaskNumber(task.number)} ${task.name}`;

/** チャットとタスクのつながり方（direct = 直につないだ・inherited = 親から引き継いだ子チャット・孫チャット・file = タスクのフォルダの中のファイルのノートのチャット） */
export const TASK_LINKS = ["direct", "inherited", "file"] as const;
export type TaskLink = (typeof TASK_LINKS)[number];
/** つながり方の呼び名（1 件の画面の「チャット」の欄の分け方と同じ言葉） */
export const TASK_LINK_LABELS: Record<TaskLink, string> = { direct: "直につないだチャット", inherited: "子チャット", file: "ファイルのチャット" };

/** タスクのフォルダの中のファイルのチャットを外せない理由（コアの断る理由と、押せない「タスクから外す」の説明で同じ文） */
export const FILE_CHAT_NOTE = "タスクのフォルダの中のファイルのチャットは外せません（ファイルをフォルダの外へ動かすと外れます）";

/**
 * 子チャットだけをつなぐ・つなぎ替える・外すのを断る理由（子チャットは家系のいちばん上の親チャットと同じタスクになる）。コア・AI の link_chat・
 * チャットの一覧のドラッグで同じ文（ドラッグを決める chatList は tasks の取り決めを読めないので、ここに置く）
 */
export const CHILD_CHAT_LINK_NOTE = "子チャットは親と同じタスクになります。別のタスクにつなぐときは、親から外してください";
export const CHILD_CHAT_UNLINK_NOTE = "子チャットは親と同じタスクになります。外すときは、親から外してください";

/** チャットに添えるタスク（つながっていなければチャットの task は null） */
export interface ChatTask {
  number: number;
  /** タスクの名前（フォルダの名前の番号より後ろ） */
  name: string;
  state: TaskState;
  /** いまの状態になった時刻（完了・取消を新しい順に並べる） */
  state_changed_at: string;
  link: TaskLink;
  /** 完了を待っている相手（完了した相手も入る。印に数えるのは chatWaits.ts の openWaitsOf。待ちを知らない本体からは届かない） */
  waits?: readonly ChatTaskWait[];
  /** 作業の進み（作業を頼まれたチャットとその先祖だけ。ほかは null。進みを知らない本体からは届かない） */
  progress?: ChatTaskProgress | null;
}
