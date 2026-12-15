// タスクの状態の一覧と番号の表示・チャットに添えるタスク（チャットにタスクを添えるので、チャットの取り決めに置く。
// チャットの取り決めは上の機能の取り決めを読めないため。@shared/tasks もここから読む）

/**
 * タスクの状態（流れの順: 検討中 → 実行待ち → 実装中 → レビュー待ち → レビュー中 → 確認待ち → レビュー指摘修正中 → 完了。完了・取消のほかはどれからも取消へ）。
 * 「待ち」は人の番・「中」は AI の番。タスクの一覧の状態のまとまり・ボードの列・タスク別の見出しもこの順に並べる
 */
export const TASK_STATES = ["considering", "ready", "running", "review_waiting", "reviewing", "confirming", "review_fixing", "done", "cancelled"] as const;
export type TaskState = (typeof TASK_STATES)[number];
export const TASK_STATE_LABELS: Record<TaskState, string> = {
  considering: "検討中",
  ready: "実行待ち",
  running: "実装中",
  review_waiting: "レビュー待ち",
  reviewing: "レビュー中",
  confirming: "確認待ち",
  review_fixing: "レビュー指摘修正中",
  done: "完了",
  cancelled: "取消",
};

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
 * タスクの一覧・ボードのタスクのレーン・サイドバーとタブのタスク別の見出しで同じ並びにする
 */
export function compareTasks(a: SortableTask, b: SortableTask): number {
  const byState = TASK_STATES.indexOf(a.state) - TASK_STATES.indexOf(b.state);
  if (byState !== 0) return byState;
  if (isClosedState(a.state)) return b.state_changed_at.localeCompare(a.state_changed_at) || a.number - b.number;
  return a.number - b.number;
}

/** タスクにつながっていないチャットのまとまりの名前（ボードの列・レーン、サイドバーとタブのタスク別の見出し） */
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

/** チャットに添えるタスク（つながっていなければチャットの task は null） */
export interface ChatTask {
  number: number;
  /** タスクの名前（フォルダの名前の番号より後ろ） */
  name: string;
  state: TaskState;
  /** いまの状態になった時刻（完了・取消を新しい順に並べる） */
  state_changed_at: string;
  link: TaskLink;
}
