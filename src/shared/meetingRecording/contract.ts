// 会議の録音の取り決め（ルートは src/features/meetingRecording/core/routes/meetingRecording.ts）。どれも端末には開かない
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { NoteArea } from "@shared/notes/areas";
import type { MeetingNoteOp } from "./noteOps";
import type { MeetingRecordingApp, MeetingRecordingSpeakers, MeetingRecordingStartRequest, MeetingRecordingStatus, MeetingRecordingSummary } from "./types";

export const meetingRecordingContract = {
  /** 会議の録音の状態（使えるか・設定の方法・言語・モデルで録り始められるか・いまの録音） */
  "GET /api/meeting-recording": route<never, MeetingRecordingStatus>(),
  /**
   * 録り始める（新しい録音のノートを作り、メインに録音のコマンドを起こしてもらう）。使えない起動・録音中は 409、準備が足りなければ理由で 400、
   * 録音のコマンドを起こせなければ 500
   */
  "POST /api/meeting-recording/start": route<MeetingRecordingStartRequest, MeetingRecordingSummary>({ status: 201 }),
  /** 録音を止める（止めたことは SSE の meeting_recording で届く。録っていなければ 409） */
  "POST /api/meeting-recording/stop": empty(),
  /** 止め忘れ・会議の終わりの問いに「続ける」と答える（録っていなければ 409） */
  "POST /api/meeting-recording/continue": empty(),
  /** 録る音に選べるアプリ（いま動いているアプリ。録音のコマンドに聞く。聞けなければ空） */
  "GET /api/meeting-recording/apps": route<never, { apps: MeetingRecordingApp[] }>(),
  /** そのノートを書いた録音（録音のノートでなければ recording は null。ノートの上の行・話者の名前の欄が読む） */
  "GET /api/meeting-recording/of-note": route<never, { recording: MeetingRecordingSummary | null }, { project_id: number; area: NoteArea; path: string }>(),
  /** 録音 1 回の様子 */
  "GET /api/meeting-recordings/:recordingId": route<never, MeetingRecordingSummary>(),
  /** 話者に名前を付ける（names は 話者 1 → 名前。空の名前は外す。ノートの「話者 1: 」を名前に置き換える。分けていなければ 409） */
  "PUT /api/meeting-recordings/:recordingId/speakers": route<{ names: Record<string, string> }, MeetingRecordingSpeakers>(),
  /** 話者を分け直す（counts は側ごとの人数。null は任せる。人数を入れた側は pyannote で分ける。録音中・分けている間は 409） */
  "POST /api/meeting-recordings/:recordingId/diarize": route<{ counts: { mic: number | null; app: number | null } }, MeetingRecordingSummary>({ status: 202 }),
  /**
   * 閉じている間の書きかけ（元の指紋 fingerprint）に当て直す後からの書き込み: その指紋より後の操作と、当てたあとのファイルの指紋 to
   * （録音のノートでない・指紋のつながりが分からなければ ops は null）。画面はノートを開いて書きかけを戻したときに読む
   */
  "GET /api/meeting-recording/ops-after": route<never, { ops: MeetingNoteOp[] | null; to: string | null }, { project_id: number; area: NoteArea; path: string; fingerprint: string }>(),
  /**
   * 画面がそのノートの書きかけを保存した・捨てた（fingerprint は残っている書きかけの元の指紋。なければ null）。
   * それより古い後からの書き込みの操作を消す（書きかけに当て直す分は要らなくなったため）
   */
  "POST /api/meeting-recording/note-settled": empty<{ project_id: number; area: NoteArea; path: string; fingerprint: string | null }>(),
} as const satisfies Contract;
