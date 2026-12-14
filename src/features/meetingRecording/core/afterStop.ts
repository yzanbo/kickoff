// 止めたあと: 残りの区切りを起こし終えるのを待ち、1 本にまとめた音声をノートの隣に置き、区切りを消して、話者を分ける。
// コアが途中で作り直されても、次に起きたときに同じ所から続ける（音声がもうノートの隣にあれば置かない・まとめていなければ kickoff-recorder merge）
import fs from "node:fs/promises";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { RecorderState } from "@shared/meetingRecording/recorderProtocol";
import type { BusEvent } from "@shared/foundation/contract";
import type { Log } from "@/foundation/core/kernel";
import type { NotesApi } from "@/features/notes/core/index";
import type { Diarize, MergeSegments } from "./helpers";
import type { ResolvedPlace } from "./notePlace";
import type { NoteWriter } from "./noteWriter";
import { diarizeSides, planSpeakers } from "./speakers";
import { summaryOf, type AppendMeta, type RecordingRow, type RecordingStore, type StoredSpeakers } from "./store";
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";
import { audioPathFor } from "@shared/meetingRecording/transcript";

export interface AfterStopDeps {
  store: RecordingStore;
  writer: NoteWriter;
  notes: Pick<NotesApi, "areaFiles">;
  resolve(place: MeetingRecordingPlace): ResolvedPlace;
  diarize: Diarize;
  merge: MergeSegments;
  /** 会議の録音のフォルダ（区切りの置き場 <recorder_id>/ がある） */
  folder: string;
  publish(e: BusEvent): void;
  log: Log;
  /** 話者を付けている・遅れた文を書いている間（AI に書かせない・アプリの中の更新を待たせる）の出入り */
  busy(id: number, on: boolean): void;
}

export function createAfterStop(d: AfterStopDeps) {
  const changed = (row: RecordingRow | null) => {
    if (row) d.publish({ type: "meeting_recording", recording: summaryOf(row) });
    return row;
  };
  const metasOf = (id: number): AppendMeta[] => d.store.ops.of(id).flatMap((o) => (o.op.kind === "append" && o.meta ? [o.meta] : []));
  const audioAbs = async (row: RecordingRow, name: string) => {
    const place = d.resolve(row.place);
    return path.join(await d.notes.areaFiles.dir(place.project, place.area), audioPathFor(row.note_path, name));
  };

  /** 話者を分けて、ノートに差し込む（失敗しても文は残し、「話者を分け直す」を出せる様子にする） */
  async function diarize(row: RecordingRow, counts: StoredSpeakers["counts"]): Promise<void> {
    d.busy(row.id, true);
    let current = changed(d.store.update(row.id, { state: "diarizing", error: null })) ?? row;
    try {
      const metas = metasOf(row.id);
      const audioPaths = new Map(await Promise.all(current.audio_files.map(async (f) => [f.name, await audioAbs(current, f.name)] as const)));
      const sides = await diarizeSides(d.diarize, current, metas, (name) => audioPaths.get(name)!, counts);
      const plan = planSpeakers({ metas, turns: sides, clockOffsetOf: () => 0, previous: current.speakers, counts });
      for (const op of plan.ops) await d.writer.apply(current, op);
      current = changed(d.store.update(row.id, { state: "done", speakers: plan.speakers })) ?? current;
    } catch (e) {
      d.log.warn(`会議の録音 ${row.id} の話者を付けられませんでした`, e);
      changed(d.store.update(row.id, { state: "no_speakers", error: `話者を付けられませんでした: ${errorMessage(e)}` }));
    } finally {
      d.busy(row.id, false);
    }
  }

  /** 音声をノートの隣に置き、区切りの置き場を消す（もう置いてあれば何もしない） */
  async function placeAudio(row: RecordingRow, state: Pick<RecorderState, "audio" | "elapsed_ms"> | null): Promise<RecordingRow> {
    const file = row.audio_files[0];
    if (!file || !row.recorder_id) return row;
    const place = d.resolve(row.place);
    const target = audioPathFor(row.note_path, file.name);
    if (await d.notes.areaFiles.exists(place.project, place.area, target)) return row;
    const source = path.join(d.folder, row.recorder_id);
    let audio = state?.audio ?? null;
    let duration = state?.elapsed_ms ?? null;
    if (!audio) {
      // Mac の終了・眠り・落ちたあとは、まとめずに止まっている
      const merged = await d.merge(source);
      audio = merged.audio;
      duration = merged.duration_ms;
    }
    await d.notes.areaFiles.place(place.project, place.area, target, path.join(source, audio));
    // 区切り（2 時間で左右 1.4GB）は、音声をノートの隣に置き、文字にし終えてから消す
    await fs.rm(source, { recursive: true, force: true });
    return d.store.update(row.id, { audio_files: [{ name: file.name, duration_ms: duration }, ...row.audio_files.slice(1)] }) ?? row;
  }

  return {
    diarize,
    /** 止めたあとの続き（transcribed は残りの区切りを起こし終えるのを待つ） */
    async run(row: RecordingRow, state: Pick<RecorderState, "audio" | "elapsed_ms"> | null, transcribed: Promise<void>): Promise<void> {
      d.busy(row.id, true);
      try {
        await transcribed;
        await d.writer.settled(row.id);
        let current = row;
        try {
          current = await placeAudio(row, state);
        } catch (e) {
          d.log.warn(`会議の録音 ${row.id} の音声をノートの隣に置けませんでした`, e);
          changed(d.store.update(row.id, { state: "no_speakers", error: `音声を置けませんでした: ${errorMessage(e)}` }));
          return;
        }
        await diarize(current, { mic: null, app: null });
      } finally {
        d.busy(row.id, false);
      }
    },
  };
}

export type AfterStop = ReturnType<typeof createAfterStop>;
