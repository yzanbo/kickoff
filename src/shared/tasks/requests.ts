// 頼むボタンの依頼（送信待ちの行のタスクの印）を、送る直前の照らし合わせで外したときの文。コアがチャットに残す知らせと、
// 新しく送った依頼を断る文を、ここに 1 か所だけ置く（画面とスマホは、チャットに残った知らせとして読む）
import { formatTaskNumber } from "@shared/chat/chatTask";

/** 頼んだあとで、いまの依頼の番号（あとから頼み直した・人が移した）か状態が変わった依頼（task = タスクの番号。印を読めなければ null） */
export const staleRequestNotice = (task: number | null): string => `${task === null ? "タスクの" : `${formatTaskNumber(task)} の`}古い依頼を、送信待ちから外しました`;

/** いまの依頼だが、送る直前の確かめ（実装後レビューのつながり・作業場所など）に合わなかった依頼（reason = 合わなかったわけ） */
export const droppedRequestNotice = (task: number, reason: string): string => `${formatTaskNumber(task)} の依頼を、送信待ちから外しました（${reason}）`;

/** 新しく送った依頼が、送る直前の照らし合わせで古くなっていたとき（409。送信待ちには入れない） */
export const STALE_REQUEST_REASON = "頼んだあとでタスクの状態か依頼が変わったため、送れません。もう一度頼んでください";
