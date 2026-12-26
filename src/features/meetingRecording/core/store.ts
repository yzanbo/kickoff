// 会議の録音の店（meeting_recordings と meeting_recording_note_ops の表。SQL はここだけに書く）
import type { DatabaseSync } from "node:sqlite";
import { bit } from "@/foundation/core/db/common";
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
  audio_files: StoredAudioFile[];
  speakers: StoredSpeakers | null;
  stop_reason: string | null;
  recorder_id: string | null;
  error: string | null;
  result_seen: boolean;
  started_at: string;
  ended_at: string | null;
}

/**
 * DB に持つ音声のファイル（画面に出す name・duration_ms と、offset_ms = その頭がノート全体の経過のどこか。
 * 「続きを録る」の行の先頭に見せる時刻は、前の音声の長さを足すため。offset_ms のない古い行は 0）
 */
export interface StoredAudioFile {
  name: string;
  duration_ms: number | null;
  offset_ms: number;
}

/** DB に持つ話者の情報（画面に出す分と、分けた区間。区間は名前の付け直し・声の見本・分け直しで使う） */
export interface StoredSpeakers extends MeetingRecordingSpeakers {
  turns: { mic: DiarTurn[]; app: DiarTurn[] };
  /** 行の鍵 → 付けた話者（分け直すときに、前に付けた「名前: 」を見つけて置き換えるため） */
  assigned: Record<string, string>;
}

/** 後に足す操作に添えて残すもの（話者を分けるときに、行の発言・語の時刻と、二重として消した時間を読む） */
export interface AppendMeta {
  /** 音声のファイルの名前（1 回の録音は 1 本の音声で、時刻はその頭から数える） */
  audio: string;
  utterances: Utterance[];
  /** 二重として消したマイクの側の時間（話者分離で外す） */
  dropped: [number, number][];
  /** 区切りの番号（起こし直した結果も、同じ番号で後から足す。区切りの番号を残す前の古い操作にはない） */
  segment?: number;
  /** 起こせなかった区切り（起こし直す所。起こせたなら null。後に同じ区切りの起こせた添え物が来れば、起こし直し済み） */
  failed?: UntranscribedSegment | null;
}

/** 起こせなかった区切り（音声のファイルの頭からの時間と、側ごとの話し声の範囲。区切りのファイルの頭から） */
export interface UntranscribedSegment {
  start_ms: number;
  end_ms: number;
  speech: { mic: [number, number][]; app: [number, number][] | null };
  /** ノートに置いた「起こせませんでした」の行（起こし直すときに、この行だけを置き換える） */
  line: string;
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
  result_seen: number;
  started_at: string;
  ended_at: string | null;
}

const toPlace = (r: Pick<Raw, "place" | "project_id">): MeetingRecordingPlace =>
  r.place === "common" || r.project_id === null ? { kind: "common" } : { kind: r.place === "hidden" ? "hidden" : "notes", project_id: r.project_id };

/** 表の project_id（共通のノートはプロジェクトの店の ID を持たないので null） */
const projectIdOf = (place: MeetingRecordingPlace): number | null => (place.kind === "common" ? null : place.project_id);

const toRow = (r: Raw): RecordingRow => ({
  id: r.id,
  place: toPlace(r),
  note_path: r.note_path,
  state: r.state as MeetingRecordingState,
  method: r.method as MeetingRecordingMethod,
  language: r.language,
  model: r.model,
  source: JSON.parse(r.source) as MeetingRecordingSource,
  audio_files: (JSON.parse(r.audio_files) as (Omit<StoredAudioFile, "offset_ms"> & { offset_ms?: number })[]).map((f) => ({ ...f, offset_ms: f.offset_ms ?? 0 })),
  speakers: r.speakers === null ? null : (JSON.parse(r.speakers) as StoredSpeakers),
  stop_reason: r.stop_reason,
  recorder_id: r.recorder_id,
  error: r.error,
  result_seen: r.result_seen === 1,
  started_at: r.started_at,
  ended_at: r.ended_at,
});

/** 録音の行の方法・言語・モデル（録り始めたときの値で、区切りを起こす・起こし直す） */
export const timedOptionsOfRow = (row: Pick<RecordingRow, "method" | "language" | "model">) => ({ method: row.method, language: row.language, model: row.model });

/** 画面に出す形に足すもの（録音中の問いと知らせはコアが録音のコマンドから受けて持ち、起こせていない区切りは操作の記録から数え、分析を始めた時刻は afterStop が持つ） */
export type SummaryExtra = Pick<MeetingRecordingSummary, "question" | "notices" | "untranscribed" | "diarizing_since">;

const NO_EXTRA: SummaryExtra = { question: null, notices: [], untranscribed: 0, diarizing_since: null };

/** 画面に出す形（区間・ノート全体の経過は出さない） */
export function summaryOf(row: RecordingRow, extra: SummaryExtra = NO_EXTRA): MeetingRecordingSummary {
  const speakers = row.speakers === null ? null : { labels: row.speakers.labels, names: row.speakers.names, samples: row.speakers.samples, counts: row.speakers.counts };
  const { method: _m, language: _l, model: _model, recorder_id: _r, audio_files, ...rest } = row;
  return { ...rest, ...extra, audio_files: audio_files.map((f) => ({ name: f.name, duration_ms: f.duration_ms })), speakers };
}

/**
 * まだ起こせていない区切り（起こせなかった区切りの添え物のうち、後に同じ音声・同じ番号の起こせた添え物が来ていないもの）。
 * 添え物は操作の記録の順（当てた順）に渡す
 */
export function untranscribedOf(metas: readonly AppendMeta[]): (UntranscribedSegment & { audio: string; segment: number })[] {
  const last = new Map<string, AppendMeta>();
  for (const m of metas) if (m.segment !== undefined) last.set(`${m.audio}#${m.segment}`, m);
  return [...last.values()].flatMap((m) => (m.failed && m.segment !== undefined ? [{ ...m.failed, audio: m.audio, segment: m.segment }] : []));
}

export type RecordingPatch = Partial<Pick<RecordingRow, "state" | "audio_files" | "speakers" | "stop_reason" | "recorder_id" | "error" | "ended_at" | "note_path" | "result_seen">>;

/** 後からの書き込みの操作を残す長さ（書きかけがあっても消す。そのときの書きかけは、いまの conflict の扱いで選んでもらう） */
const OP_KEEP_DAYS = 30;
/** 添え物のない操作（消してよい操作）の条件 */
const WITHOUT_META = "COALESCE(json_type(op, '$.meta'), 'null') <> 'object'";

export function createRecordingStore(db: DatabaseSync) {
  const select = "SELECT id, project_id, place, note_path, state, method, language, model, source, audio_files, speakers, stop_reason, recorder_id, error, result_seen, started_at, ended_at FROM meeting_recordings";
  const opsOf = (recordingId: number): StoredOp[] => {
    const rows = db.prepare("SELECT id, op, fingerprint FROM meeting_recording_note_ops WHERE recording_id = ? ORDER BY id").all(recordingId) as { id: number; op: string; fingerprint: string }[];
    return rows.map((r) => ({ id: r.id, fingerprint: r.fingerprint, ...(JSON.parse(r.op) as { op: MeetingNoteOp; base: string | null; meta: AppendMeta | null }) }));
  };
  const one = (where: string, ...args: (string | number | null)[]): RecordingRow | null => {
    const r = db.prepare(`${select} ${where}`).get(...args) as Raw | undefined;
    return r ? toRow(r) : null;
  };
  const many = (where: string, ...args: (string | number | null)[]): RecordingRow[] => (db.prepare(`${select} ${where}`).all(...args) as unknown as Raw[]).map(toRow);
  const get = (id: number): RecordingRow | null => one("WHERE id = ?", id);
  return {
    get,
    /** 録っている録音（同時に 1 つ） */
    current: (): RecordingRow | null => one("WHERE state = 'recording' ORDER BY id DESC LIMIT 1"),
    /** 録音のコマンドの区切りの置き場の名前の録音 */
    byRecorderId: (recorderId: string): RecordingRow | null => one("WHERE recorder_id = ?", recorderId),
    /** 済んでいない録音（コアを作り直したあとに続きを流す） */
    unfinished: (): RecordingRow[] => many("WHERE state IN ('recording', 'processing', 'diarizing') ORDER BY id"),
    /** そのノートの録音（新しい順） */
    ofNote: (place: MeetingRecordingPlace, notePath: string): RecordingRow[] =>
      many("WHERE place = ? AND project_id IS ? AND note_path = ? ORDER BY id DESC", place.kind, projectIdOf(place), notePath),
    /** そのノートの済んでいない録音（新しい順。様子を配るたびに聞かれるので、済んだ録音の話者の区間を読まない） */
    unfinishedOfNote: (place: MeetingRecordingPlace, notePath: string): RecordingRow[] =>
      many("WHERE state IN ('recording', 'processing', 'diarizing') AND place = ? AND project_id IS ? AND note_path = ? ORDER BY id DESC", place.kind, projectIdOf(place), notePath),
    /** その置き場所の録音（動かしたノート・音声の付け替えで、パスの前の部分で探す） */
    inPlace: (place: MeetingRecordingPlace): RecordingRow[] => many("WHERE place = ? AND project_id IS ? ORDER BY id", place.kind, projectIdOf(place)),
    /** その置き場所の、フォルダ folder の中のノート（録音を始めている途中のものは、ノートがまだないことがあるので入れない。同じノートの録音は 1 つにまとめる） */
    notesIn: (place: MeetingRecordingPlace, folder: string): { note_path: string; trashed: boolean }[] =>
      (
        db
          .prepare("SELECT note_path, MIN(trashed) AS trashed FROM meeting_recordings WHERE place = ? AND project_id IS ? AND state <> 'recording' AND substr(note_path, 1, length(?)) = ? GROUP BY note_path ORDER BY note_path")
          .all(place.kind, projectIdOf(place), `${folder}/`, `${folder}/`) as { note_path: string; trashed: number }[]
      ).map((r) => ({ note_path: r.note_path, trashed: r.trashed === 1 })),
    /** ノート（かフォルダ）をゴミ箱に入れた印を付ける・外す（フォルダなら中のノートの録音すべて） */
    setTrashed: (place: MeetingRecordingPlace, path: string, on: boolean) =>
      void db
        .prepare(`UPDATE meeting_recordings SET trashed = ?, updated_at = ${NOW} WHERE place = ? AND project_id IS ? AND (note_path = ? OR substr(note_path, 1, length(?)) = ?)`)
        .run(bit(on), place.kind, projectIdOf(place), path, `${path}/`, `${path}/`),
    /** Kickoff の中でノートを動かした（動かせたなら、あるので、ゴミ箱に入れた印も外す。置き場所・ノートのパス・音声の名前を付け替える） */
    relocate(id: number, place: MeetingRecordingPlace, notePath: string, audioFiles: StoredAudioFile[]): void {
      db.prepare(`UPDATE meeting_recordings SET project_id = ?, place = ?, note_path = ?, audio_files = ?, trashed = 0, updated_at = ${NOW} WHERE id = ?`).run(
        projectIdOf(place),
        place.kind,
        notePath,
        JSON.stringify(audioFiles),
        id,
      );
    },
    insert(row: Pick<RecordingRow, "place" | "note_path" | "method" | "language" | "model" | "source" | "recorder_id">): RecordingRow {
      const { lastInsertRowid } = db
        .prepare("INSERT INTO meeting_recordings (project_id, place, note_path, state, method, language, model, source, recorder_id) VALUES (?, ?, ?, 'recording', ?, ?, ?, ?, ?)")
        .run(projectIdOf(row.place), row.place.kind, row.note_path, row.method, row.language, row.model, JSON.stringify(row.source), row.recorder_id);
      return get(Number(lastInsertRowid))!;
    },
    update(id: number, patch: RecordingPatch): RecordingRow | null {
      const sets: string[] = [];
      const values: (string | number | null)[] = [];
      for (const [key, value] of Object.entries(patch)) {
        sets.push(`${key} = ?`);
        values.push(typeof value === "boolean" ? bit(value) : value === null || typeof value === "string" || typeof value === "number" ? value : JSON.stringify(value));
      }
      if (sets.length > 0) db.prepare(`UPDATE meeting_recordings SET ${sets.join(", ")}, updated_at = ${NOW} WHERE id = ?`).run(...values, id);
      return get(id);
    },
    /** そのノートの録音すべてを見終えたことにする（続きを録ったノートで、別の録音の知らせがあとから出ないように）。変わった録音を返す */
    seeNote(place: MeetingRecordingPlace, notePath: string): RecordingRow[] {
      const where = "place = ? AND project_id IS ? AND note_path = ? AND result_seen = 0";
      const args = [place.kind, projectIdOf(place), notePath];
      const ids = many(`WHERE ${where} ORDER BY id`, ...args).map((r) => r.id);
      db.prepare(`UPDATE meeting_recordings SET result_seen = 1, updated_at = ${NOW} WHERE ${where}`).run(...args);
      return ids.flatMap((id) => get(id) ?? []);
    },
    delete: (id: number) => void db.prepare("DELETE FROM meeting_recordings WHERE id = ?").run(id),
    ops: {
      add(recordingId: number, op: MeetingNoteOp, base: string | null, meta: AppendMeta | null, fingerprint: string): void {
        db.prepare("INSERT INTO meeting_recording_note_ops (recording_id, op, fingerprint) VALUES (?, ?, ?)").run(recordingId, JSON.stringify({ op, base, meta }), fingerprint);
      },
      /** 録音の操作（当てた順） */
      of: opsOf,
      /** 録音の添え物（行の発言と語の時刻・起こせなかった区切り）を、当てた順に */
      metas: (recordingId: number): AppendMeta[] => opsOf(recordingId).flatMap((o) => (o.meta ? [o.meta] : [])),
      /**
       * 録音の opId より前の操作を消す（書きかけに当て直す分が要らなくなった）。添え物のある操作（区切りを足す・起こし直す）は、行の発言と語の時刻
       * （話者を分け直すのに要る）と起こせなかった区切りを持つので残す（当て直すのは、書きかけの元の指紋の操作より後だけなので、残しても二重にならない）
       */
      deleteBefore: (recordingId: number, opId: number) =>
        void db.prepare(`DELETE FROM meeting_recording_note_ops WHERE recording_id = ? AND id < ? AND ${WITHOUT_META}`).run(recordingId, opId),
      /** 音声の名前を変えた（添え物の音声の名前も付け替える: 話者を分け直す・起こし直すときに、行の音声の名前で探すため） */
      renameAudio: (recordingId: number, from: string, to: string) =>
        void db
          .prepare("UPDATE meeting_recording_note_ops SET op = json_set(op, '$.meta.audio', ?) WHERE recording_id = ? AND json_extract(op, '$.meta.audio') = ?")
          .run(to, recordingId, from),
      /** 古い操作を消す（話者を分けるのに要る、添え物のある操作は残す） */
      prune: () => void db.prepare(`DELETE FROM meeting_recording_note_ops WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${OP_KEEP_DAYS} days') AND ${WITHOUT_META}`).run(),
    },
  };
}

export type RecordingStore = ReturnType<typeof createRecordingStore>;
