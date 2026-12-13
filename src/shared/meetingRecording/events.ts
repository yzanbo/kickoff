// 会議の録音の SSE の種類（どれも端末には届けない）
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { NoteArea } from "@shared/notes/areas";
import type { MeetingNoteOp } from "./noteOps";
import type { MeetingRecordingSummary } from "./types";

export const meetingRecordingEvents = {
  /** 録音 1 回の様子が変わった（始めた・止めた・話者を付けた・名前を付けた） */
  meeting_recording: event<{ recording: MeetingRecordingSummary }>(),
  /**
   * 録音のノートに後からの書き込みを当てた（話者の差し込み・遅れて届いた文）。開いている編集は同じ操作を当て、保存の元の指紋を fingerprint にする
   * （⌘Z の履歴には入れない）。base は当てる前のファイルの指紋
   */
  meeting_recording_note_op: event<{ project_id: number; area: NoteArea; path: string; op: MeetingNoteOp; base: string | null; fingerprint: string }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof meetingRecordingEvents> {}
}
