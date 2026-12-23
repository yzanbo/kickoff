// 会議の録音のコアの流れ: 録り始める（starter）・録音のコマンドにつなぐ・区切りを順に文字にして書き足す・止まったら afterStop へ。
// どのノートかは DB に持ち、コアが作り直されても、動いている録音のコマンドにつなぎ直して続ける。つなげなければ recovery で続きを決める
import { readdir } from "node:fs/promises";
import path from "node:path";
import { createSerial } from "@shared/foundation/serial";
import { stopReasonText, withContinueHint } from "@shared/meetingRecording/alerts";
import type { RecorderEvent, RecorderSegment, RecorderState } from "@shared/meetingRecording/recorderProtocol";
import type { MeetingRecordingStartRequest, MeetingRecordingStatus, MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { Conflict } from "@/foundation/core/errors";
import { isDirectory } from "@/foundation/core/system/paths";
import type { AfterStop } from "./afterStop";
import type { RecorderConnect, RecorderConnection } from "./recorderClient";
import { createRecovery, type RecoveryDeps, type StopState } from "./recovery";
import { transcribeSegment } from "./segmentTranscriber";
import { isRecorderId, startContinuation, startNew, timedOptionsOf } from "./starter";
import { timedOptionsOfRow, type RecordingRow } from "./store";
import type { Utterance } from "./transcriptModel";

/** 切れたあと、つなぎ直すまで（メインの作り直し・一時の固まり） */
const RECONNECT_MS = 1000;

export interface RecordingSessionDeps extends RecoveryDeps {
  afterStop: AfterStop;
  /** 画面に出す形（録音中の問いと知らせ・起こせていない区切りを足す） */
  summarize(row: RecordingRow): MeetingRecordingSummary;
  /** 録音のコマンドを守る pid に足す・外す（guard。自分を守る仕組みに止めさせない） */
  protectPid(pid: number, on: boolean): void;
  /** 人数を入れて分け直せる macOS か（status の can_recount） */
  canRecount: boolean;
  connect: RecorderConnect;
}

export function createRecordingSession(d: RecordingSessionDeps) {
  const { k, store } = d;
  let conn: RecorderConnection | null = null;
  let connecting: Promise<boolean> | null = null;
  let protectedPid: number | null = null;
  /** 起こし終えた（起こし始めた）区切り: `${録音の id}:${区切りの番号}`（録音ごとに音声は 1 本なので、番号で見分けられる） */
  const started = new Set<string>();
  /** 録音ごとに、区切りを起こす順に 1 つずつ流す（止めたあと、残りを起こし終えるのを待つ） */
  const serial = createSerial<number>();
  /** それまでに並べた区切りを起こし終える（失敗しても済む）のを待つ */
  const transcribed = (id: number) => serial(id, () => Promise.resolve());
  /** 前の区切りのアプリの側の発言（区切りの切れ目の二重を見分ける） */
  const previousApp = new Map<number, Utterance[]>();
  const finishing = new Set<number>();
  /** コアを止める（つなぎ直さない） */
  let closed = false;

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
    serial(row.id, async () => {
      const t = await transcribeSegment(
        { voice: d.voice },
        { folder, segment, opts: timedOptionsOfRow(row), place: { audio: audio.name, clockOffsetMs: audio.offset_ms }, previousApp: previousApp.get(row.id) ?? [] },
      );
      if (t.error) k.log.warn(`会議の録音 ${row.id} の区切り ${segment.index} を起こせませんでした: ${t.error}`);
      previousApp.set(row.id, t.app);
      await d.writer.apply(row, t.op, t.meta);
      if (t.error) d.publishRow(store.get(row.id));
    }).catch((e: unknown) => k.log.warn(`会議の録音 ${row.id} の区切り ${segment.index} を書けませんでした`, e));
  }

  /** 止まった録音を、止めたあとの続きへ渡す（1 回だけ）。quiet は知らせを出さない（録り直しで別に知らせる） */
  function finish(row: RecordingRow, state: StopState | null, quiet = false) {
    if (finishing.has(row.id)) return;
    finishing.add(row.id);
    protect(null);
    if (row.recorder_id) d.alerts.forget(row.recorder_id);
    const reason = state?.stop_reason ?? "error";
    const next = store.update(row.id, { state: "processing", stop_reason: reason === "user" ? null : reason, ended_at: k.clock.iso() }) ?? row;
    d.publishRow(next);
    // 利用者が止めたのでなければ、止まったことと続きの録り方を知らせる（眠る前に止まったら、起きたときに届く）
    if (reason !== "user" && !quiet) notify(withContinueHint(stopReasonText(reason)));
    void d.afterStop.run(next, state, transcribed(row.id)).finally(() => {
      finishing.delete(row.id);
      previousApp.delete(row.id);
    });
  }

  const recovery = createRecovery(d, { finishing, protect, notify, enqueue, finish, connect: () => connect(), transcribed });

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

  /** 録音のコマンドにつなぐ（つないでいれば何もしない） */
  const connect = (): Promise<boolean> =>
    (connecting ??= (async () => {
      if (conn) return true;
      conn = await d.connect({
        onEvent,
        onIncompatible: recovery.markIncompatible,
        onClose: () => {
          conn = null;
          protect(null);
          // 録っている途中で切れたら、つなぎ直してみて、だめなら状態のファイルで続きを決める
          if (closed || !store.current()) return;
          k.clock.setTimeout(() => {
            // 待つ間に閉じたら、つなぎ直さない（閉じたあとに録り直しを起こさないため）
            if (closed) return;
            void connect().then((ok) => (ok ? undefined : recovery.recoverWithoutLink(true)));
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
  async function begun(launched: { row: RecordingRow; pid: number }): Promise<MeetingRecordingSummary> {
    protect(launched.pid);
    await connect();
    d.publishRow(launched.row);
    return d.summarize(launched.row);
  }

  return {
    connect,
    recording: () => store.current() !== null,
    async status(): Promise<MeetingRecordingStatus> {
      const reason = await d.voice.timedUnreadyReason(timedOptionsOf(k.settings.get()));
      const current = store.current();
      return { available: d.host !== null, can_recount: d.canRecount, ready: reason === null, reason, current: current ? d.summarize(current) : null, after_stop: store.unfinished().filter((r) => r.state !== "recording").map(d.summarize) };
    },
    /** 録り始める（録音は同時に 1 つ。準備が足りなければ録音のコマンドを起こさない） */
    start: async (req: MeetingRecordingStartRequest) => begun(await startNew(d, req, stopNow)),
    /** 「続きを録る」: 止まった録音と同じノートの続きに録る（話者を付け終えてから） */
    async recordContinuation(prev: RecordingRow): Promise<MeetingRecordingSummary> {
      if (prev.state !== "done" && prev.state !== "no_speakers") throw new Conflict("音声の保存と話者の分析が終わってから、続きを録れます");
      const duration = prev.audio_files[0]?.duration_ms;
      if (duration === null || duration === undefined) throw new Conflict("音声をまとめ終えていません");
      return begun(await startContinuation(d, prev, duration));
    },
    stop() {
      if (!store.current()) throw new Conflict("会議の録音をしていません");
      if (!conn?.send({ type: "stop" })) throw new Conflict("会議の録音のコマンドとつながっていません。メニューバーの Kickoff から止めてください");
    },
    /** 「会議の録音を続ける」: 止め忘れの問いに、止めずに録り続けると答える */
    keepRecording() {
      if (!store.current()) throw new Conflict("会議の録音をしていません");
      if (!conn?.send({ type: "continue" })) throw new Conflict("会議の録音のコマンドとつながっていません");
    },
    /** 起動したとき: 済んでいない録音の続きを流す（録っていればつなぎ直す。つなげなければ状態のファイルで決める） */
    async resume(): Promise<void> {
      store.ops.prune();
      for (const row of store.unfinished()) {
        for (const o of store.ops.of(row.id)) if (o.op.kind === "append") started.add(`${row.id}:${o.op.segment}`);
        if (row.state === "recording") {
          if (!(await connect())) await recovery.recoverWithoutLink(false);
          continue;
        }
        // 止めたあとの途中でコアが作り直された: 残りの区切りを起こし、音声を置く所から続ける
        const read = row.recorder_id ? await recovery.readState(row.recorder_id) : ({ kind: "missing" } as const);
        if (read.kind === "unreadable") {
          await recovery.giveUp(row);
          continue;
        }
        const state = read.kind === "state" ? read.state : null;
        finishing.add(row.id);
        // 起こし終える前（processing）なら、音声を置くと区切りが消えるので先に起こす（起こし終えた区切りは started で飛ばす）。
        // 分析まで進んでいれば起こし終えている（片付けの途中で消えた区切りを、起こせなかったことにしない）
        if (row.state === "processing") for (const segment of await recovery.segmentsOf(row, state)) enqueue(row, segment);
        void d.afterStop.run(row, state, transcribed(row.id)).finally(() => {
          finishing.delete(row.id);
          previousApp.delete(row.id);
        });
      }
    },
    /**
     * DB を控えに戻したあと: 済んでいない録音は続けない（控えのあとに書き足したノートへ、同じ文を二度書かないため）。区切りが残っていればノートの隣へ移し、
     * 行のない録音（控えのあとに録った）の区切りの場所を返す
     */
    async stopAfterRestore(): Promise<string[]> {
      for (const row of store.unfinished()) {
        if (row.recorder_id && (await isDirectory(path.join(d.folder, row.recorder_id)))) await recovery.giveUp(row);
        else d.publishRow(store.update(row.id, { state: "failed", error: "データを控えに戻したため、この録音の続きを扱えませんでした", ended_at: row.ended_at ?? k.clock.iso() }));
      }
      const names = await readdir(d.folder).catch(() => [] as string[]);
      return names.filter((name) => isRecorderId(name) && !store.byRecorderId(name)).map((name) => path.join(d.folder, name));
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
