// 会議の録音がメインのプロセスに頼むこと（Electron のアプリのコアのプロセスだけにある。daemon・一時のコアでは null = 録音のボタンを出さない）
import type { PrivacyPane } from "@shared/meetingRecording/alerts";
import type { MeetingRecordingMenuPlace, MeetingRecordingPlace, MeetingRecordingSpawnRequest, MeetingRecordingSpawnResult } from "@shared/meetingRecording/types";

export interface MeetingRecordingHost {
  /** 録音のコマンドを起こしてもらう（起こすのはメインだけ: Kickoff の終了・コアが落ちたときの片付けで止めないため） */
  spawn(request: MeetingRecordingSpawnRequest): Promise<MeetingRecordingSpawnResult>;
  /** 録っていないときに、ほかのアプリの上でも効くキーが押された */
  onKeyPressed(fn: () => void): void;
  /** メニューバーの「会議の録音を始める」で置き場所が選ばれた */
  onStartAt(fn: (place: MeetingRecordingPlace) => void): void;
  /** メニューバーの「会議の録音を始める」に並べる置き場所（変わったときだけ。並べ方は menuPlaces） */
  setPlaces(places: MeetingRecordingMenuPlace[]): void;
  /** 話者を付けている・遅れた文を書いている間か（アプリの中の更新は、録音のコマンドが終わったあとも、これが済むまで待つ） */
  setBusy(busy: boolean): void;
  /** Mac の通知（キー・メニューバーから録り始められなかった・止まった・問いと知らせ・録り直しの結果など。ウィンドウがなくても届くように、メインが出す） */
  notify(title: string, body: string): void;
  /** キーから始められず、置き場所を選んでもらう: Mac の通知を出し、メニューバーのメニューを開く（「会議の録音を始める」から選べる） */
  askPlace(title: string, body: string): void;
  /** システム設定の許可の項目を開く（マイクを断られた・Mac の音を録れていないときの案内。画面から頼まれる） */
  openPrivacy(pane: PrivacyPane): void;
}
