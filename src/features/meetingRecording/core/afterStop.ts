// 止めたあと: 残りの区切りを起こし終えるのを待ち、1 本にまとめた音声をノートの隣に置き、区切りを消して、話者を分ける。
// コアが途中で作り直されても、次に起きたときに同じ所から続ける（音声がもうノートの隣にあれば置かない・まとめていなければ kickoff-recorder merge）
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { RecorderState } from "@shared/meetingRecording/recorderProtocol";
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";
import type { VoiceApi } from "@/features/voice/core/index";
import type { Clock } from "@/foundation/core/clock";
import type { Log } from "@/foundation/core/kernel";
import type { NotesApi } from "@/features/notes/core/index";
import type { Diarize, ExtractAudio, MergeSegments } from "./helpers";
import type { ResolvedPlace } from "./notePlace";
import type { NoteWriter } from "./noteWriter";
import { keepRecorderLog } from "./recorderLogs";
import { diarizeSides, planSpeakers } from "./speakers";
import { transcribeSegment } from "./segmentTranscriber";
import { timedOptionsOfRow, untranscribedOf, type RecordingRow, type RecordingStore, type StoredSpeakers } from "./store";
import { audioPathFor } from "@shared/meetingRecording/transcript";

export interface AfterStopDeps {
  store: RecordingStore;
  writer: NoteWriter;
  notes: Pick<NotesApi, "areaFiles">;
  resolve(place: MeetingRecordingPlace): ResolvedPlace;
  diarize: Diarize;
  merge: MergeSegments;
  extract: ExtractAudio;
  voice: VoiceApi;
  /** 録音の様子を画面へ（SSE の meeting_recording。null は何もしない） */
  publishRow(row: RecordingRow | null): void;
  /** 会議の録音のフォルダ（区切りの置き場 <recorder_id>/ がある） */
  folder: string;
  log: Log;
  clock: Pick<Clock, "iso">;
  /** 話者を付けている・遅れた文を書いている間（AI に書かせない・アプリの中の更新を待たせる）の出入り */
  busy(id: number, on: boolean): void;
}

export function createAfterStop(d: AfterStopDeps) {
  const changed = (row: RecordingRow | null) => {
    d.publishRow(row);
    return row;
  };
  /** 話者の分析を始めた時刻（録音の ID ごと。起動し直すと分析も初めからなので、表に残さない） */
  const since = new Map<number, string>();
  const metasOf = (id: number) => d.store.ops.metas(id);
  const audioAbs = async (row: RecordingRow, name: string) => {
    const place = d.resolve(row.place);
    return path.join(await d.notes.areaFiles.dir(place.project, place.area), audioPathFor(row.note_path, name));
  };

  /**
   * 話者を分けて、ノートに差し込む（失敗しても文は残し、「話者を分け直す」を出せる様子にする）。
   * again = 人が頼んだ分け直し。頼んだ人はもう結果を見ているので、済んでも知らせない（失敗は、どちらでも知らせる）
   */
  async function diarize(row: RecordingRow, counts: StoredSpeakers["counts"], { again = false } = {}): Promise<void> {
    d.busy(row.id, true);
    since.set(row.id, d.clock.iso());
    let current = changed(d.store.update(row.id, { state: "diarizing", error: null, ...(again ? { result_seen: true } : {}) })) ?? row;
    try {
      const metas = metasOf(row.id);
      const audioPaths = new Map(await Promise.all(current.audio_files.map(async (f) => [f.name, await audioAbs(current, f.name)] as const)));
      const sides = await diarizeSides(d.diarize, current, metas, (name) => audioPaths.get(name)!, counts);
      const offset = current.audio_files[0]?.offset_ms ?? 0;
      const plan = planSpeakers({ metas, turns: sides, clockOffsetMs: offset, previous: current.speakers, counts });
      for (const op of plan.ops) await d.writer.apply(current, op);
      current = changed(d.store.update(row.id, { state: "done", speakers: plan.speakers })) ?? current;
    } catch (e) {
      d.log.warn(`会議の録音 ${row.id} の話者を分けられませんでした`, e);
      changed(d.store.update(row.id, { state: "no_speakers", result_seen: false, error: errorMessage(e) }));
    } finally {
      since.delete(row.id);
      d.busy(row.id, false);
    }
  }

  /**
   * 区切りの置き場を消す（2 時間で左右 1.4GB。ログだけは原因を追えるよう残す）。音声はもう置いてあるので、消せなくても続きは止めない。
   * まとめた音声がまだ残っていれば消さない: 別のディスクへ写している途中で終わったのかもしれず、消すと完全な音声を失う
   */
  async function clearSegments(recorderId: string): Promise<void> {
    const source = path.join(d.folder, recorderId);
    try {
      const names = await fs.readdir(source).catch(() => null);
      if (!names || names.some((name) => name.endsWith(".m4a"))) return;
      await keepRecorderLog(d.folder, recorderId);
      await fs.rm(source, { recursive: true, force: true });
    } catch (e) {
      d.log.warn(`会議の録音の区切りの置き場 ${recorderId} を消せませんでした`, e);
    }
  }

  /** 音声をノートの隣に置き、区切りの置き場を消す（もう置いてあれば、残った片付けだけをする） */
  async function placeAudio(row: RecordingRow, state: Pick<RecorderState, "audio" | "elapsed_ms"> | null): Promise<RecordingRow> {
    const file = row.audio_files[0];
    if (!file || !row.recorder_id) return row;
    const place = d.resolve(row.place);
    const target = audioPathFor(row.note_path, file.name);
    if (await d.notes.areaFiles.exists(place.project, place.area, target)) {
      await clearSegments(row.recorder_id);
      return row;
    }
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
    // 長さは、置いたらすぐ残す（区切りを消している間に終わると、音声はあるのに長さが分からず、続きも録れず分け直しもできなくなる）。
    // 起こし直し（長さの分かる processing）と取り違えないよう、状態も一緒に進める
    const placed = d.store.update(row.id, { state: "diarizing", audio_files: [{ ...file, duration_ms: duration }, ...row.audio_files.slice(1)] }) ?? row;
    await clearSegments(row.recorder_id);
    return placed;
  }

  /**
   * 起こせなかった区切りを起こし直す（まとめた音声から区切りの時間を書き出して起こし、その区切りの「起こせませんでした」の行だけを置き換える）。
   * 話者を分けたあとなら、分けた区間で新しい行にも話者を付ける（分け直さない）。起こしている間は止めたあとの続きと同じく書かせない
   */
  async function retranscribe(row: RecordingRow): Promise<void> {
    const before = row.state;
    d.busy(row.id, true);
    changed(d.store.update(row.id, { state: "processing", result_seen: true }));
    let dir: string | null = null;
    try {
      dir = await fs.mkdtemp(path.join(os.tmpdir(), "kickoff-meeting-retry-"));
      const offset = row.audio_files[0]?.offset_ms ?? 0;
      for (const p of untranscribedOf(metasOf(row.id))) {
        const file = `seg-${p.segment}.caf`;
        await d.extract({ audio: await audioAbs(row, p.audio), fromMs: p.start_ms, toMs: p.end_ms, out: path.join(dir, file) });
        const segment = { index: p.segment, file, start_ms: p.start_ms, end_ms: p.end_ms, speech: p.speech };
        const t = await transcribeSegment({ voice: d.voice }, { folder: dir, segment, opts: timedOptionsOfRow(row), place: { audio: p.audio, clockOffsetMs: offset }, previousApp: [] });
        if (t.error) {
          d.log.warn(`会議の録音 ${row.id} の区切り ${p.segment} をまた起こせませんでした: ${t.error}`);
          continue;
        }
        await d.writer.apply(row, { kind: "replace", expect: [p.line], lines: t.op.lines }, t.meta);
      }
      const current = d.store.get(row.id) ?? row;
      if (current.speakers) {
        const plan = planSpeakers({ metas: metasOf(row.id), turns: current.speakers.turns, clockOffsetMs: offset, previous: current.speakers, counts: current.speakers.counts });
        for (const op of plan.ops) await d.writer.apply(current, op);
        d.store.update(row.id, { speakers: plan.speakers });
      }
    } finally {
      // 片付けに失敗しても、状態は必ず元に戻す（戻らないと、ノートを書き換えられないまま残る）
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch((e: unknown) => d.log.warn("起こし直しの一時フォルダを消せませんでした", e));
      changed(d.store.update(row.id, { state: before }));
      d.busy(row.id, false);
    }
  }

  return {
    diarize,
    retranscribe,
    /** 話者の分析を始めた時刻（分析中でなければ null） */
    diarizingSince: (row: Pick<RecordingRow, "id" | "state">): string | null => (row.state === "diarizing" ? (since.get(row.id) ?? null) : null),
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
          changed(d.store.update(row.id, { state: "no_speakers", result_seen: false, error: `音声を置けませんでした: ${errorMessage(e)}` }));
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
