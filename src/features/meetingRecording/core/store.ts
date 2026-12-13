// 会議の録音の店（meeting_recordings と meeting_recording_note_ops の表。SQL はここだけに書く）
import type { DatabaseSync } from "node:sqlite";
import { NOW } from "@/foundation/core/db/db";
import type { MeetingNoteOp } from "@shared/meetingRecording/noteOps";
import type {
  MeetingRecordingMethod,
  MeetingRecordingPlace,
  MeetingRecordingSource,
  MeetingRecordingSpeakers,
  MeetingRecordingState,
  MeetingRecordingSummary,
} from "@shared/meetingRecording/types";
import type { DiarTurn } from "./speakerModel";
import type { Utterance } from "./transcriptModel";

/** 録音 1 回（DB の行を読んだ形） */
export interface RecordingRow {
  id: number;
  place: MeetingRecordingPlace;
  note_path: string;
  state: MeetingRecordingState;
  method: MeetingRecordingMethod;
  language: string;
  model: string;
  source: MeetingRecordingSource;
  audio_files: { name: string; duration_ms: number | null }[];
  speakers: StoredSpeakers | null;
  stop_reason: string | null;
  recorder_id: string | null;
  error: string | null;
  started_at: string;
  ended_at: string | null;
}

/** DB に持つ話者の情報（画面に出す分と、分けた区間。区間は名前の付け直し・声の見本・分け直しで使う） */
export interface StoredSpeakers extends MeetingRecordingSpeakers {
  turns: { mic: DiarTurn[]; app: DiarTurn[] };
  /** 行の鍵 → 付けた話者（分け直すときに、前に付けた「名前: 」を見つけて置き換えるため） */
  assigned: Record<string, string>;
}

/** 後に足す操作に添えて残すもの（話者を分けるときに、行の発言・語の時刻と、二重として消した時間を読む） */
export interface AppendMeta {
  /** 音声のファイルの名前と、その録音の頭が音声のファイルの頭からどこか（続きの音声も、その録音の頭から数える） */
  audio: string;
  utterances: Utterance[];
  /** 二重として消したマイクの側の時間（話者分離で外す） */
  dropped: [number, number][];
}

/** DB に残す操作（当てる前の指紋 base と、後に足す操作の添え物） */
export interface StoredOp {
  id: number;
  op: MeetingNoteOp;
  base: string | null;
  meta: AppendMeta | null;
  fingerprint: string;
}

interface Raw {
  id: number;
  project_id: number | null;
  place: string;
  note_path: string;
  state: string;
  method: string;
  language: string;
  model: string;
  source: string;
  audio_files: string;
  speakers: string | null;
  stop_reason: string | null;
  recorder_id: string | null;
  error: string | null;
  started_at: string;
  ended_at: string | null;
}

const toPlace = (r: Pick<Raw, "place" | "project_id">): MeetingRecordingPlace =>
  r.place === "common" || r.project_id === null ? { kind: "common" } : { kind: r.place === "hidden" ? "hidden" : "notes", project_id: r.project_id };

const toRow = (r: Raw): RecordingRow => ({
  id: r.id,
  place: toPlace(r),
  note_path: r.note_path,
  state: r.state as MeetingRecordingState,
  method: r.method as MeetingRecordingMethod,
  language: r.language,
  model: r.model,
  source: JSON.parse(r.source) as MeetingRecordingSource,
  audio_files: JSON.parse(r.audio_files) as RecordingRow["audio_files"],
  speakers: r.speakers === null ? null : (JSON.parse(r.speakers) as StoredSpeakers),
  stop_reason: r.stop_reason,
  recorder_id: r.recorder_id,
  error: r.error,
  started_at: r.started_at,
  ended_at: r.ended_at,
});

/** 画面に出す形（区間は出さない） */
export function summaryOf(row: RecordingRow): MeetingRecordingSummary {
  const speakers = row.speakers === null ? null : { labels: row.speakers.labels, names: row.speakers.names, samples: row.speakers.samples, counts: row.speakers.counts };
  const { method: _m, language: _l, model: _model, recorder_id: _r, ...rest } = row;
  return { ...rest, speakers };
}

export type RecordingPatch = Partial<Pick<RecordingRow, "state" | "audio_files" | "speakers" | "stop_reason" | "recorder_id" | "error" | "ended_at" | "note_path">>;

/** 後からの書き込みの操作を残す長さ（書きかけがあっても消す。そのときの書きかけは、いまの conflict の扱いで選んでもらう） */
const OP_KEEP_DAYS = 30;

export function createRecordingStore(db: DatabaseSync) {
  const select = "SELECT id, project_id, place, note_path, state, method, language, model, source, audio_files, speakers, stop_reason, recorder_id, error, started_at, ended_at FROM meeting_recordings";
  const get = (id: number): RecordingRow | null => {
    const r = db.prepare(`${select} WHERE id = ?`).get(id) as Raw | undefined;
    return r ? toRow(r) : null;
  };
  return {
    get,
    /** 録っている録音（同時に 1 つ） */
    current: (): RecordingRow | null => {
      const r = db.prepare(`${select} WHERE state = 'recording' ORDER BY id DESC LIMIT 1`).get() as Raw | undefined;
      return r ? toRow(r) : null;
    },
    /** 録音のコマンドの区切りの置き場の名前の録音 */
    byRecorderId: (recorderId: string): RecordingRow | null => {
      const r = db.prepare(`${select} WHERE recorder_id = ?`).get(recorderId) as Raw | undefined;
      return r ? toRow(r) : null;
    },
    /** 済んでいない録音（コアを作り直したあとに続きを流す） */
    unfinished: (): RecordingRow[] => (db.prepare(`${select} WHERE state IN ('recording', 'processing', 'diarizing') ORDER BY id`).all() as unknown as Raw[]).map(toRow),
    /** そのノートの録音（新しい順） */
    ofNote: (place: MeetingRecordingPlace, notePath: string): RecordingRow[] =>
      (db.prepare(`${select} WHERE place = ? AND project_id IS ? AND note_path = ? ORDER BY id DESC`).all(place.kind, place.kind === "common" ? null : place.project_id, notePath) as unknown as Raw[]).map(toRow),
    insert(row: Pick<RecordingRow, "place" | "note_path" | "method" | "language" | "model" | "source" | "recorder_id">): RecordingRow {
      const projectId = row.place.kind === "common" ? null : row.place.project_id;
      const { lastInsertRowid } = db
        .prepare("INSERT INTO meeting_recordings (project_id, place, note_path, state, method, language, model, source, recorder_id) VALUES (?, ?, ?, 'recording', ?, ?, ?, ?, ?)")
        .run(projectId, row.place.kind, row.note_path, row.method, row.language, row.model, JSON.stringify(row.source), row.recorder_id);
      return get(Number(lastInsertRowid))!;
    },
    update(id: number, patch: RecordingPatch): RecordingRow | null {
      const sets: string[] = [];
      const values: (string | number | null)[] = [];
      for (const [key, value] of Object.entries(patch)) {
        sets.push(`${key} = ?`);
        values.push(value === null || typeof value === "string" || typeof value === "number" ? value : JSON.stringify(value));
      }
      if (sets.length > 0) db.prepare(`UPDATE meeting_recordings SET ${sets.join(", ")}, updated_at = ${NOW} WHERE id = ?`).run(...values, id);
      return get(id);
    },
    delete: (id: number) => void db.prepare("DELETE FROM meeting_recordings WHERE id = ?").run(id),
    ops: {
      add(recordingId: number, op: MeetingNoteOp, base: string | null, meta: AppendMeta | null, fingerprint: string): void {
        db.prepare("INSERT INTO meeting_recording_note_ops (recording_id, op, fingerprint) VALUES (?, ?, ?)").run(recordingId, JSON.stringify({ op, base, meta }), fingerprint);
      },
      /** 録音の操作（当てた順） */
      of(recordingId: number): StoredOp[] {
        const rows = db.prepare("SELECT id, op, fingerprint FROM meeting_recording_note_ops WHERE recording_id = ? ORDER BY id").all(recordingId) as { id: number; op: string; fingerprint: string }[];
        return rows.map((r) => ({ id: r.id, fingerprint: r.fingerprint, ...(JSON.parse(r.op) as { op: MeetingNoteOp; base: string | null; meta: AppendMeta | null }) }));
      },
      /**
       * 録音の opId より前の操作を消す（書きかけに当て直す分が要らなくなった）。後に足す操作は、行の発言と語の時刻（話者を分け直すのに要る）を持つので残す
       * （当て直すのは、書きかけの元の指紋の操作より後だけなので、残しても二重にならない）
       */
      deleteBefore: (recordingId: number, opId: number) =>
        void db.prepare("DELETE FROM meeting_recording_note_ops WHERE recording_id = ? AND id < ? AND json_extract(op, '$.op.kind') <> 'append'").run(recordingId, opId),
      /** 古い操作を消す（話者を分けるのに要る、後に足す操作は残す） */
      prune: () => void db.prepare(`DELETE FROM meeting_recording_note_ops WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${OP_KEEP_DAYS} days') AND json_extract(op, '$.op.kind') <> 'append'`).run(),
    },
  };
}

export type RecordingStore = ReturnType<typeof createRecordingStore>;
