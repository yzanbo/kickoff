// 頼むボタンの依頼（送信待ちの行のタスクの印）を、送る直前の照らし合わせで外したときの文。コアがチャットに残す知らせと、
// 新しく送った依頼を断る文を、ここに 1 か所だけ置く（画面とスマホは、チャットに残った知らせとして読む）。
// 作業を頼まれたチャットの止まった作業を取り消したあとに、その AI へ添える文もここ
import { formatTaskNumber, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";

/** 頼んだあとで、いまの依頼の番号（あとから頼み直した・人が移した）か状態が変わった依頼（task = タスクの番号。印を読めなければ null） */
export const staleRequestNotice = (task: number | null): string => `${task === null ? "タスクの" : `${formatTaskNumber(task)} の`}古い依頼を、送信待ちから外しました`;

/** いまの依頼だが、送る直前の確かめ（実装後レビューのつながり・作業場所など）に合わなかった依頼（reason = 合わなかったわけ） */
export const droppedRequestNotice = (task: number, reason: string): string => `${formatTaskNumber(task)} の依頼を、送信待ちから外しました（${reason}）`;

/** いまは送れないだけの依頼（送信待ちに戻して止める。reason = 送れないわけ） */
export const heldRequestNotice = (task: number, reason: string): string => `${formatTaskNumber(task)} の依頼を送らずに、送信待ちを止めました。${reason}`;

/** 新しく送った依頼が、送る直前の照らし合わせで古くなっていたとき（409。送信待ちには入れない） */
export const STALE_REQUEST_REASON = "頼んだあとでタスクの状態か依頼が変わったため、送れません。もう一度頼んでください";

/**
 * AI が止まっているあいだに人がタスクの状態を青の状態から移したとき、前の作業を頼まれたチャットと、止まった作業を取り消したチャットの次の実行に
 * 一度だけ添える文（to = 移した先）。自動では再開しないので、人がそのチャットで送ったときに届く
 */
export const movedWhileStoppedNote = (task: number, to: TaskState): string =>
  `Kickoff からの知らせ（利用者の発言ではありません）: 止まっているあいだに、利用者がタスク ${formatTaskNumber(task)} を${TASK_STATE_LABELS[to]}へ移しました。`;
