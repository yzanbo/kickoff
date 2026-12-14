// 話者に名前を付ける: ノートの中の前の名前の「名前: 」を新しい名前に書き替え、付けた名前を表に残す（ラベルと同じ名前・空は名前なし）
import type { MeetingRecordingSpeakers } from "@shared/meetingRecording/types";
import { Conflict } from "@/foundation/core/errors";
import type { NoteWriter } from "./noteWriter";
import { summaryOf, type RecordingRow, type RecordingStore } from "./store";

export interface SpeakerNamesDeps {
  store: RecordingStore;
  writer: NoteWriter;
  publishRow(row: RecordingRow | null): void;
}

export async function renameSpeakers(d: SpeakerNamesDeps, row: RecordingRow, names: Record<string, string>): Promise<MeetingRecordingSpeakers> {
  const speakers = row.speakers;
  if (!speakers) throw new Conflict("まだ話者を分けていません");
  const next: Record<string, string> = {};
  for (const label of speakers.labels) {
    const name = names[label]?.trim();
    if (name && name !== label) next[label] = name;
    const from = speakers.names[label] ?? label;
    const to = next[label] ?? label;
    if (from !== to) await d.writer.apply(row, { kind: "rename", audio: row.audio_files.map((f) => f.name), from, to });
  }
  const updated = d.store.update(row.id, { speakers: { ...speakers, names: next } });
  d.publishRow(updated);
  return summaryOf(updated ?? row).speakers!;
}
