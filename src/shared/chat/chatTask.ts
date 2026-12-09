// タスクの状態の一覧と番号の表示・チャットに添えるタスク（チャットにタスクを添えるので、チャットの取り決めに置く。
// チャットの取り決めは上の機能の取り決めを読めないため。@shared/tasks もここから読む）

/** タスクの状態（流れの順: 検討中 → 実行待ち → 実行中 → 済。検討中・実行待ち・実行中から取消へ） */
export const TASK_STATES = ["considering", "ready", "running", "done", "cancelled"] as const;
export type TaskState = (typeof TASK_STATES)[number];
export const TASK_STATE_LABELS: Record<TaskState, string> = { considering: "検討中", ready: "実行待ち", running: "実行中", done: "済", cancelled: "取消" };

/** タスクの番号の表示（4 桁にそろえ、超えたらそのまま。10000 は 9999 の次） */
export const formatTaskNumber = (n: number): string => String(n).padStart(4, "0");

/** チャットとタスクのつながり方（direct = 直につないだ・inherited = 親から引き継いだ子チャット・孫チャット・file = タスクのフォルダの中のファイルのノートのチャット） */
export const TASK_LINKS = ["direct", "inherited", "file"] as const;
export type TaskLink = (typeof TASK_LINKS)[number];
/** つながり方の呼び名（1 件の画面の「チャット」の欄の分け方と同じ言葉） */
export const TASK_LINK_LABELS: Record<TaskLink, string> = { direct: "直につないだチャット", inherited: "子チャット", file: "ファイルのチャット" };

/** チャットに添えるタスク（つながっていなければチャットの task は null） */
export interface ChatTask {
  number: number;
  /** タスクの名前（フォルダの名前の番号より後ろ） */
  name: string;
  state: TaskState;
  /** いまの状態になった時刻（済・取消を新しい順に並べる） */
  state_changed_at: string;
  link: TaskLink;
}
