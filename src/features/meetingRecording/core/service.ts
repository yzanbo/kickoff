// 会議の録音のコアの流れ: 録り始める（starter）・録音のコマンドにつなぐ・区切りを順に文字にして書き足す・止まったら afterStop へ。
// どのノートかは DB に持ち、コアが作り直されても、動いている録音のコマンドにつなぎ直して続ける。録っている途中で録音のコマンドが落ちたら、
// Kickoff が動いている間だけ同じノートの続きに録り直す（起動のときに見つけた分は録り直さない: そのとき Kickoff は止まっていたため）
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { INCOMPATIBLE_STOP_REASON, stopReasonText } from "@shared/meetingRecording/alerts";
import { RECORDER_STATE_FILE, type RecorderEvent, type RecorderSegment, type RecorderState } from "@shared/meetingRecording/recorderProtocol";
import { restartedLine } from "@shared/meetingRecording/transcript";
import type { MeetingRecordingStartRequest, MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { Conflict } from "@/foundation/core/errors";
import type { AfterStop } from "./afterStop";
import type { LiveAlerts } from "./liveAlerts";
import type { RecorderConnect, RecorderConnection } from "./recorderClient";
import { readRecorderState, unlistedSegments, type ReadState } from "./recorderState";
import { transcribeSegment } from "./segmentTranscriber";
import { startContinuation, startNew, type StarterDeps } from "./starter";
import type { RecordingRow } from "./store";
import type { Utterance } from "./transcriptModel";

/** 切れたあと、つなぎ直すまで（メインの作り直し・一時の固まり） */
const RECONNECT_MS = 1000;
/** これより短く録って落ちた録音は録り直さない（起こすたびにすぐ落ちる録音のコマンドを、起こし続けないため） */
const RESTART_MIN_MS = 30_000;
/** 話せない古い形の録音のコマンドに止めるよう送ったあと、止まり終えるのを待つ上限と間 */
const OLD_STOP_WAIT_MS = 60_000;
const OLD_STOP_POLL_MS = 1000;

export interface RecordingSessionDeps extends StarterDeps {
  afterStop: AfterStop;
  alerts: LiveAlerts;
  /** 画面に出す形（録音中の問いと知らせ・起こせていない区切りを足す） */
  summarize(row: RecordingRow): MeetingRecordingSummary;
  /** 録音のコマンドを守る pid に足す・外す（guard。自分を守る仕組みに止めさせない） */
  protectPid(pid: number, on: boolean): void;
  /** 人数を入れて分け直せる macOS か（status の can_recount） */
  canRecount: boolean;
  connect: RecorderConnect;
  folder: string;
  /** 残した状態を読めない録音の区切りを、ノートの隣のフォルダへ移す（A67） */
  keepSegments(row: RecordingRow): Promise<void>;
}

export function createRecordingSession(d: RecordingSessionDeps) {
  const { k, store } = d;
  let conn: RecorderConnection | null = null;
  let connecting: Promise<boolean> | null = null;
  let protectedPid: number | null = null;
  /** つなごうとした録音のコマンドが、話せない古い形だった */
  let incompatible = false;
  /** 起こし終えた（起こし始めた）区切り: `${録音の id}:${区切りの番号}`（録音ごとに音声は 1 本なので、番号で見分けられる） */
  const started = new Set<string>();
  /** 録音ごとの、起こす順の鎖（止めたあと、残りを起こし終えるのを待つ） */
  const chains = new Map<number, Promise<void>>();
  /** 前の区切りのアプリの側の発言（区切りの切れ目の二重を見分ける） */
  const previousApp = new Map<number, Utterance[]>();
  const finishing = new Set<number>();
  /** コアを止める（つなぎ直さない） */
  let closed = false;

  const publish = (row: RecordingRow | null) => {
    if (row) k.bus.publish({ type: "meeting_recording", recording: d.summarize(row) });
  };
  const notify = (body: string) => d.host?.notify("会議の録音", body);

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
    const audio = row.audio_files[0];
    const run = (chains.get(row.id) ?? Promise.resolve()).then(async () => {
      const t = await transcribeSegment(
        { voice: d.voice },
        { folder, segment, opts: { method: row.method, language: row.language, model: row.model }, place: { audio: audio.name, clockOffsetMs: audio.offset_ms }, previousApp: previousApp.get(row.id) ?? [] },
      );
      if (t.error) k.log.warn(`会議の録音 ${row.id} の区切り ${segment.index} を起こせませんでした: ${t.error}`);
      previousApp.set(row.id, t.app);
      await d.writer.apply(row, t.op, t.meta);
      if (t.error) publish(store.get(row.id));
    });
    chains.set(row.id, run.catch((e: unknown) => k.log.warn(`会議の録音 ${row.id} の区切り ${segment.index} を書けませんでした`, e)));
  }

  /** 止まった録音を、止めたあとの続きへ渡す（1 回だけ）。quiet は知らせを出さない（録り直しで別に知らせる） */
  function finish(row: RecordingRow, state: Pick<RecorderState, "audio" | "elapsed_ms" | "stop_reason"> | null, quiet = false) {
    if (finishing.has(row.id)) return;
    finishing.add(row.id);
    protect(null);
    if (row.recorder_id) d.alerts.forget(row.recorder_id);
    const reason = state?.stop_reason ?? "error";
    const next = store.update(row.id, { state: "processing", stop_reason: reason === "user" ? null : reason, ended_at: new Date(k.clock.now()).toISOString() }) ?? row;
    publish(next);
    // 利用者が止めたのでなければ、止まったことと続きの録り方を知らせる（眠る前に止まったら、起きたときに届く）
    if (reason !== "user" && !quiet) notify(`${stopReasonText(reason)}。録音のノートの上の行の「続きを録る」で、同じノートの続きに録れます`);
    void d.afterStop.run(next, state, chains.get(row.id) ?? Promise.resolve()).finally(() => {
      finishing.delete(row.id);
      previousApp.delete(row.id);
    });
  }

  /** 残した状態を読めない録音（A67）: 区切りをノートの隣へ移して残し、続きは扱わない */
  async function giveUp(row: RecordingRow) {
    finishing.add(row.id);
    protect(null);
    if (row.recorder_id) d.alerts.forget(row.recorder_id);
    let error = "この録音の続きを扱えませんでした（音声は残しました）";
    try {
      await d.keepSegments(row);
    } catch (e) {
      k.log.warn(`会議の録音 ${row.id} の区切りをノートの隣に移せませんでした`, e);
      error = `この録音の続きを扱えませんでした（区切りは Kickoff のデータのフォルダに残っています: ${errorMessage(e)}）`;
    }
    publish(store.update(row.id, { state: "failed", error, ended_at: row.ended_at ?? new Date(k.clock.now()).toISOString() }));
    notify(error);
    finishing.delete(row.id);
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
    d.alerts.onEvent(event);
    if (event.type === "welcome" || event.type === "state" || event.type === "stopped") onState(event.state);
    else if (event.type === "segment") {
      const row = store.current();
      if (row) enqueue(row, event.segment);
    }
  }

  const readState = (recorderId: string): Promise<ReadState> => readRecorderState(path.join(d.folder, recorderId, RECORDER_STATE_FILE));

  /** 話せない古い形の録音のコマンド: メインが止めるよう送ったので、止まり終える（まとめた音声を書き終える）のを待つ */
  async function waitOldStopped(recorderId: string): Promise<ReadState> {
    const deadline = k.clock.now() + OLD_STOP_WAIT_MS;
    for (;;) {
      const read = await readState(recorderId);
      if (read.kind !== "state" || read.state.state === "stopped" || k.clock.now() >= deadline) return read;
      await k.clock.sleep(OLD_STOP_POLL_MS);
    }
  }

  /**
   * つなげなかったとき: 録っているはずの録音は、状態のファイルで続きを決める（落ちて書けなかったなら、まとめから）。
   * restart は Kickoff が動いている間に落ちたとき（録っている途中で落ちていれば、同じノートの続きに録り直す）
   */
  async function recoverWithoutLink(restart: boolean) {
    const row = store.current();
    if (!row?.recorder_id) return;
    const wasIncompatible = incompatible;
    incompatible = false;
    const read = wasIncompatible ? await waitOldStopped(row.recorder_id) : await readState(row.recorder_id);
    if (read.kind === "unreadable") return giveUp(row);
    const listed = read.kind === "state" ? read.state : null;
    // 録っている途中で落ちたら、書きかけだった区切りもファイルから拾う
    const lost = listed?.state === "recording" ? await unlistedSegments(path.join(d.folder, row.recorder_id), listed.segments ?? []) : [];
    const state = listed ? { ...listed, segments: [...(listed.segments ?? []), ...lost] } : null;
    if (state) for (const segment of state.segments) enqueue(row, segment);
    if (wasIncompatible) return finish(row, { audio: state?.state === "stopped" ? state.audio : null, elapsed_ms: state?.elapsed_ms ?? 0, stop_reason: INCOMPATIBLE_STOP_REASON as RecorderState["stop_reason"] });
    if (state?.state === "stopped") return finish(row, state);
    const crashed = !state || state.state === "recording";
    const recordedMs = Math.max(0, ...(state?.segments ?? []).map((s) => s.end_ms));
    const again = restart && crashed && d.host !== null && recordedMs >= RESTART_MIN_MS;
    finish(row, { audio: null, elapsed_ms: state?.elapsed_ms ?? 0, stop_reason: state?.stop_reason ?? "error" }, again);
    if (again) await restartAfterCrash(row, state, recordedMs);
  }

  /** 録っている途中で落ちた録音の続きを、同じノートに録り直す（録れなかった時間はノートの行と知らせに出す） */
  async function restartAfterCrash(row: RecordingRow, state: RecorderState | null, recordedMs: number) {
    const lastAudio = row.audio_files[0];
    const lostMs = state ? k.clock.now() - (Date.parse(state.started_at) + state.elapsed_ms) : 0;
    const line = restartedLine((lastAudio?.offset_ms ?? 0) + recordedMs, lostMs);
    try {
      const next = await startContinuation(d, row, recordedMs);
      protect(next.pid);
      await connect();
      publish(next.row);
      notify(line.slice(1, -1));
      // 落ちた録音の残りの区切りを書き終えてから、録り直した所の行を置く（続きの行はこの行の後ろに足される）
      void (chains.get(row.id) ?? Promise.resolve()).then(() => d.writer.apply(next.row, { kind: "append", segment: 0, lines: [line] })).catch((e: unknown) => k.log.warn("録り直した所の行を書けませんでした", e));
    } catch (e) {
      k.log.warn(`会議の録音 ${row.id} を録り直せませんでした`, e);
      notify(`${stopReasonText("error")}（録り直せませんでした: ${errorMessage(e)}）。録音のノートの上の行の「続きを録る」で、同じノートの続きに録れます`);
    }
  }

  /** 録音のコマンドにつなぐ（つないでいれば何もしない） */
  const connect = (): Promise<boolean> =>
    (connecting ??= (async () => {
      if (conn) return true;
      conn = await d.connect({
        onEvent,
        onIncompatible: () => void (incompatible = true),
        onClose: () => {
          conn = null;
          protect(null);
          // 録っている途中で切れたら、つなぎ直してみて、だめなら状態のファイルで続きを決める
          if (closed || !store.current()) return;
          k.clock.setTimeout(() => {
            // 待つ間に閉じたら、つなぎ直さない（閉じたあとに録り直しを起こさないため）
            if (closed) return;
            void connect().then((ok) => (ok ? undefined : recoverWithoutLink(true)));
          }, RECONNECT_MS);
        },
      });
      return conn !== null;
    })().finally(() => (connecting = null)));

  const stopNow = async () => {
    await connect();
    conn?.send({ type: "stop" });
  };

  /** 始めた録音につなぎ、知らせる */
  async function begun(started: { row: RecordingRow; pid: number }): Promise<MeetingRecordingSummary> {
    protect(started.pid);
    await connect();
    publish(started.row);
    return d.summarize(started.row);
  }

  return {
    connect,
    recording: () => store.current() !== null,
    async status(): Promise<MeetingRecordingStatus> {
      const s = k.settings.get();
      const reason = await d.voice.timedUnreadyReason({ method: s.meeting_recording_method, language: s.meeting_recording_language, model: s.meeting_recording_model });
      const current = store.current();
      return { available: d.host !== null, can_recount: d.canRecount, ready: reason === null, reason, current: current ? d.summarize(current) : null };
    },
    /** 録り始める（録音は同時に 1 つ。準備が足りなければ録音のコマンドを起こさない） */
    start: async (req: MeetingRecordingStartRequest) => begun(await startNew(d, req, stopNow)),
    /** 続きを録る（止まった録音と同じノートの続きに。話者を付け終えてから） */
    async continueInNote(prev: RecordingRow): Promise<MeetingRecordingSummary> {
      if (prev.state !== "done" && prev.state !== "no_speakers") throw new Conflict("音声をまとめて話者を付け終えてから、続きを録れます");
      const duration = prev.audio_files[0]?.duration_ms;
      if (duration === null || duration === undefined) throw new Conflict("音声をまとめ終えていません");
      return begun(await startContinuation(d, prev, duration));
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
          if (!(await connect())) await recoverWithoutLink(false);
          continue;
        }
        // 止めたあとの途中でコアが作り直された: 音声を置く所から続ける
        const read = row.recorder_id ? await readState(row.recorder_id) : ({ kind: "missing" } as const);
        if (read.kind === "unreadable") {
          await giveUp(row);
          continue;
        }
        finishing.add(row.id);
        void d.afterStop.run(row, read.kind === "state" ? read.state : null, Promise.resolve()).finally(() => finishing.delete(row.id));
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
