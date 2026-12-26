// 会議の録音のテストのデータ（テストからだけ使う）
import type { MeetingRecordingSummary } from "./types";

/** 録音（id 1・プロジェクト 3 のノート・録音中・Mac の音すべて・まとめていない音声 1 本。patch で上書き） */
export function makeRecordingSummary(patch: Partial<MeetingRecordingSummary> = {}): MeetingRecordingSummary {
  return {
    id: 1,
    place: { kind: "notes", project_id: 3 },
    note_path: "_recordings/2026-12-13 10-00.md",
    state: "recording",
    source: { kind: "all" },
    audio_files: [{ name: "2026-12-13 10-00.m4a", duration_ms: null }],
    speakers: null,
    stop_reason: null,
    error: null,
    question: null,
    notices: [],
    untranscribed: 0,
    result_seen: false,
    diarizing_since: null,
    started_at: "2026-12-13T01:00:00.000Z",
    ended_at: null,
    ...patch,
  };
}
