// 会議の録音がメインのプロセスに頼むこと（Electron のアプリのコアのプロセスだけにある。daemon・一時のコアでは null = 録音のボタンを出さない）
import type { MeetingRecordingSpawnRequest, MeetingRecordingSpawnResult } from "@shared/meetingRecording/types";

export interface MeetingRecordingHost {
  /** 録音のコマンドを起こしてもらう（起こすのはメインだけ: Kickoff の終了・コアが落ちたときの片付けで止めないため） */
  spawn(request: MeetingRecordingSpawnRequest): Promise<MeetingRecordingSpawnResult>;
  /** 録っていないときに、ほかのアプリの上でも効くキーが押された */
  onKeyPressed(fn: () => void): void;
  /** 話者を付けている・遅れた文を書いている間か（アプリの中の更新は、録音のコマンドが終わったあとも、これが済むまで待つ） */
  setBusy(busy: boolean): void;
  /** Mac の通知（キーから録り始められなかったとき。ウィンドウがなくても届くように、メインが出す） */
  notify(title: string, body: string): void;
}
