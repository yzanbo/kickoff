// 会議の録音のコアの流れ: 録り始める（録音のノートを作り、メインに録音のコマンドを起こしてもらう）・録音のコマンドにつなぐ・区切りを順に文字にして書き足す・
// 止まったら afterStop へ。どのノートかは DB に持ち、コアが作り直されても、動いている録音のコマンドにつなぎ直して続ける
import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { errorMessage } from "@shared/foundation/errors";
import { RECORDER_STATE_FILE, type RecorderEvent, type RecorderSegment, type RecorderState } from "@shared/meetingRecording/recorderProtocol";
import { recordingNoteTemplate } from "@shared/meetingRecording/transcript";
import type { MeetingRecordingStartRequest, MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import type { Kernel } from "@/foundation/core/kernel";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { VoiceApi } from "@/features/voice/core/index";
import type { AfterStop } from "./afterStop";
import type { MeetingRecordingHost } from "./host";
import { audioNameFor, recordingNotePath, recordingStamp, recordingTitle, type ResolvedPlace } from "./notePlace";
import type { NoteWriter } from "./noteWriter";
import type { RecorderConnect, RecorderConnection } from "./recorderClient";
import { transcribeSegment } from "./segmentTranscriber";
import { summaryOf, type RecordingRow, type RecordingStore } from "./store";
import type { Utterance } from "./transcriptModel";
import type { NotesApi } from "@/features/notes/core/index";
import type { MeetingRecordingPlace } from "@shared/meetingRecording/types";

/** 切れたあと、つなぎ直すまで（メインの作り直し・一時の固まり） */
const RECONNECT_MS = 1000;

export interface RecordingSessionDeps {
  k: Kernel;
  store: RecordingStore;
  writer: NoteWriter;
  afterStop: AfterStop;
  voice: VoiceApi;
  notes: Pick<NotesApi, "areaFiles">;
  resolve(place: MeetingRecordingPlace): ResolvedPlace;
  /** 録音のコマンドを守る pid に足す・外す（guard。自分を守る仕組みに止めさせない） */
  protectPid(pid: number, on: boolean): void;
  host: MeetingRecordingHost | null;
  /** 人数を入れて分け直せる macOS か（status の can_recount） */
  canRecount: boolean;
  connect: RecorderConnect;
  folder: string;
}

export function createRecordingSession(d: RecordingSessionDeps) {
  const { k, store } = d;
  let conn: RecorderConnection | null = null;
  let connecting: Promise<boolean> | null = null;
  let protectedPid: number | null = null;
  /** 起こし終えた（起こし始めた）区切り: `${録音の id}:${区切りの番号}` */
  const started = new Set<string>();
  /** 録音ごとの、起こす順の鎖（止めたあと、残りを起こし終えるのを待つ） */
  const chains = new Map<number, Promise<void>>();
  /** 前の区切りのアプリの側の発言（区切りの切れ目の二重を見分ける） */
  const previousApp = new Map<number, Utterance[]>();
  const finishing = new Set<number>();
  /** コアを止める（つなぎ直さない） */
  let closed = false;

  const publish = (row: RecordingRow | null) => {
    if (row) k.bus.publish({ type: "meeting_recording", recording: summaryOf(row) });
  };

  const protect = (pid: number | null) => {
    if (protectedPid === pid) return;
    if (protectedPid !== null) d.protectPid(protectedPid, false);
    protectedPid = pid;
    if (pid !== null) d.protectPid(pid, true);
  };

  /** 区切りを順に文字にして書き足す（起こし始めたものは二度起こさない） */
  function enqueue(row: RecordingRow, segment: RecorderSegment) {
    const key = `${row.id}:${segment.index}`;
    if (started.has(key) || !row.recorder_id) return;
    started.add(key);
    const folder = path.join(d.folder, row.recorder_id);
    const run = (chains.get(row.id) ?? Promise.resolve()).then(async () => {
      const t = await transcribeSegment(
        { voice: d.voice },
        { folder, segment, opts: { method: row.method, language: row.language, model: row.model }, place: { audio: row.audio_files[0].name, clockOffsetMs: 0 }, previousApp: previousApp.get(row.id) ?? [] },
      );
      if (t.error) k.log.warn(`会議の録音 ${row.id} の区切り ${segment.index} を起こせませんでした: ${t.error}`);
      previousApp.set(row.id, t.app);
      await d.writer.apply(row, t.op, t.meta);
    });
    chains.set(row.id, run.catch((e: unknown) => k.log.warn(`会議の録音 ${row.id} の区切り ${segment.index} を書けませんでした`, e)));
  }

  /** 止まった録音を、止めたあとの続きへ渡す（1 回だけ） */
  function finish(row: RecordingRow, state: Pick<RecorderState, "audio" | "elapsed_ms" | "stop_reason"> | null) {
    if (finishing.has(row.id)) return;
    finishing.add(row.id);
    protect(null);
    const reason = state?.stop_reason ?? "error";
    const next = store.update(row.id, { state: "processing", stop_reason: reason === "user" ? null : reason, ended_at: new Date(k.clock.now()).toISOString() }) ?? row;
    publish(next);
    void d.afterStop.run(next, state, chains.get(row.id) ?? Promise.resolve()).finally(() => {
      finishing.delete(row.id);
      previousApp.delete(row.id);
    });
  }

  /** 録音のコマンドの様子（つないだとき・止まったとき）: まだ起こしていない区切りを起こし、止まっていれば続きへ */
  function onState(state: RecorderState) {
    const row = store.byRecorderId(state.id);
    if (!row) return;
    if (state.state === "recording" || state.state === "finishing") protect(state.pid);
    for (const segment of state.segments ?? []) enqueue(row, segment);
    if ((state.state === "stopped" || state.state === "failed") && row.state === "recording") finish(row, state);
  }

  function onEvent(event: RecorderEvent) {
    if (event.type === "welcome" || event.type === "state" || event.type === "stopped") onState(event.state);
    else if (event.type === "segment") {
      const row = store.current();
      if (row) enqueue(row, event.segment);
    }
  }

  /** 録音のコマンドの状態のファイル（つなげないとき: 落ちた・止まったあと） */
  const readState = async (recorderId: string): Promise<RecorderState | null> =>
    fs.readFile(path.join(d.folder, recorderId, RECORDER_STATE_FILE), "utf8").then((t) => JSON.parse(t) as RecorderState, () => null);

  /** つなげなかったとき: 録っているはずの録音は、状態のファイルで続きを決める（落ちて書けなかったなら、まとめから） */
  async function recoverWithoutLink() {
    const row = store.current();
    if (!row?.recorder_id) return;
    const state = await readState(row.recorder_id);
    if (state) for (const segment of state.segments ?? []) enqueue(row, segment);
    finish(row, state && state.state === "stopped" ? state : { audio: null, elapsed_ms: state?.elapsed_ms ?? 0, stop_reason: state?.stop_reason ?? "error" });
  }

  /** 録音のコマンドにつなぐ（つないでいれば何もしない） */
  const connect = (): Promise<boolean> =>
    (connecting ??= (async () => {
      if (conn) return true;
      conn = await d.connect({
        onEvent,
        onClose: () => {
          conn = null;
          protect(null);
          // 録っている途中で切れたら、つなぎ直してみて、だめなら状態のファイルで続きを決める
          if (closed || !store.current()) return;
          k.clock.setTimeout(() => void connect().then((ok) => (ok ? undefined : recoverWithoutLink())), RECONNECT_MS);
        },
      });
      return conn !== null;
    })().finally(() => (connecting = null)));

  return {
    connect,
    recording: () => store.current() !== null,
    async status(): Promise<MeetingRecordingStatus> {
      const s = k.settings.get();
      const reason = await d.voice.timedUnreadyReason({ method: s.meeting_recording_method, language: s.meeting_recording_language, model: s.meeting_recording_model });
      const current = store.current();
      return { available: d.host !== null, can_recount: d.canRecount, ready: reason === null, reason, current: current ? summaryOf(current) : null };
    },
    /** 録り始める（録音は同時に 1 つ。準備が足りなければ録音のコマンドを起こさない） */
    async start(req: MeetingRecordingStartRequest): Promise<MeetingRecordingSummary> {
      if (!d.host) throw new Conflict("この起動では会議の録音を使えません（Kickoff のアプリから使ってください）");
      if (store.current()) throw new Conflict("会議の録音中です。止めてから始めてください");
      const s = k.settings.get();
      const opts = { method: s.meeting_recording_method, language: s.meeting_recording_language, model: s.meeting_recording_model };
      const reason = await d.voice.timedUnreadyReason(opts);
      if (reason) throw new Invalid(reason);
      const place = d.resolve(req.place);
      const dir = await d.notes.areaFiles.dir(place.project, place.area);
      const at = new Date(k.clock.now());
      const notePath = await recordingNotePath(at, (file) => d.notes.areaFiles.exists(place.project, place.area, file));
      const recorderId = `${recordingStamp(at).replace(/\D/g, "")}-${randomBytes(3).toString("hex")}`;
      let row = store.insert({ place: req.place, note_path: notePath, ...opts, source: req.source, recorder_id: recorderId });
      row = store.update(row.id, { audio_files: [{ name: audioNameFor(notePath, 0), duration_ms: null }] }) ?? row;
      const spawned = await d.host.spawn({ id: recorderId, source: req.source, watch: [dir], place: place.label }).catch((e: unknown) => ({ ok: false as const, error: errorMessage(e) }));
      if (!spawned.ok) {
        store.delete(row.id);
        throw new Error(spawned.error);
      }
      try {
        await d.notes.areaFiles.create(place.project, place.area, notePath, recordingNoteTemplate(recordingTitle(at)));
        await d.writer.apply(row, { kind: "created" });
      } catch (e) {
        // ノートを作れなければ録らない（録った音の行き先がない）
        await connect();
        conn?.send({ type: "stop" });
        store.delete(row.id);
        throw e;
      }
      k.settings.update({ meeting_recording_last_place: req.place, meeting_recording_last_source: req.source });
      protect(spawned.pid);
      await connect();
      publish(row);
      return summaryOf(row);
    },
    stop() {
      if (!store.current()) throw new Conflict("会議の録音をしていません");
      if (!conn?.send({ type: "stop" })) throw new Conflict("会議の録音のコマンドとつながっていません。メニューバーの Kickoff から止めてください");
    },
    continueRecording() {
      if (!store.current()) throw new Conflict("会議の録音をしていません");
      if (!conn?.send({ type: "continue" })) throw new Conflict("会議の録音のコマンドとつながっていません");
    },
    /** 起動したとき: 済んでいない録音の続きを流す（録っていればつなぎ直す。つなげなければ状態のファイルで決める） */
    async resume(): Promise<void> {
      store.ops.prune();
      for (const row of store.unfinished()) {
        for (const o of store.ops.of(row.id)) if (o.op.kind === "append") started.add(`${row.id}:${o.op.segment}`);
        if (row.state === "recording") {
          if (!(await connect())) await recoverWithoutLink();
        } else {
          // 止めたあとの途中でコアが作り直された: 音声を置く所から続ける
          const state = row.recorder_id ? await readState(row.recorder_id) : null;
          finishing.add(row.id);
          void d.afterStop.run(row, state, Promise.resolve()).finally(() => finishing.delete(row.id));
        }
      }
    },
    close() {
      closed = true;
      conn?.close();
      conn = null;
      protect(null);
    },
  };
}

export type RecordingSession = ReturnType<typeof createRecordingSession>;
