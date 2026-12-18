// 片付けの知らせ（AI が完了・取消にしたタスクの 1 件の画面に出し、つないだチャットのアーカイブ・ワークツリーを消すのを選ばせるか、完了・取消にする前の状態へ戻させる）の
// 形と文。コアの要約・断りと画面の知らせが同じものを使う
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskLock } from "./lock";

/** 片付けの知らせを出す状態（AI がこの状態へ移したときだけ出し、ほかの状態へ移すと消す） */
export const CLEANUP_NOTICE_STATES: readonly TaskState[] = ["done", "cancelled"];

/** 片付けの知らせ（要約の cleanup_notice。出ていなければ null） */
export interface TaskCleanupNotice {
  /** ［完了にしない］で戻す先（状態の履歴の最後の行 = 完了・取消へ移した行の from。AI がレビュー中から完了にしたときは、中断で戻った先） */
  back: TaskState;
  /** 戻す先が青で、完了・取消にした AI のチャットかその子孫が作業中なら、その様子（ロックと同じ形と文。ほかは null で、いつでも戻せる） */
  back_lock: TaskLock | null;
  /** つないだチャット（子孫も。アーカイブしたものは除く）のどれかが作業中か（作業中の家系はアーカイブしないので、終わるまで片付けを選ばせない） */
  chats_working: boolean;
}

/** ［片付ける］の本文（ワークツリーは画面が 1 つずつ確かめて消すので、ここには入れない） */
export interface TaskCleanupBody {
  /** つないだチャットもアーカイブするか（作業中の家系はしまわずに残す） */
  archive_chats: boolean;
}

/** つないだチャットが作業中のあいだの［片付ける］の断り（画面の知らせにも出す） */
export const CLEANUP_WAIT_NOTE = "片付けは、AI の作業が終わると選べます";

/** 片付けの知らせが出ていないときの［片付ける］の断り（ほかの画面で閉じた・状態を移したあとに押した） */
export const CLEANUP_NOT_SHOWN = "片付けの知らせは出ていません";
