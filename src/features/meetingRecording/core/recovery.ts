// 録音のコマンドとつなげないときの立て直し（service が使う）: 残した状態のファイルで続きを決め、読めなければ区切りをノートの隣へ移して諦める。
// Kickoff が動いている間に録っている途中で落ちたら、同じノートの続きに録り直す（起動のときに見つけた分は録り直さない: そのとき Kickoff は止まっていたため）
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import { INCOMPATIBLE_STOP_REASON, stopReasonText, withContinueHint } from "@shared/meetingRecording/alerts";
import { RECORDER_STATE_FILE, type RecorderSegment, type RecorderState, type RecorderStopReason } from "@shared/meetingRecording/recorderProtocol";
import { restartedLine } from "@shared/meetingRecording/transcript";
import type { LiveAlerts } from "./liveAlerts";
import { readRecorderState, unlistedSegments, type ReadState } from "./recorderState";
import { startContinuation, type StarterDeps } from "./starter";
import type { RecordingRow } from "./store";

/** これより短く録って落ちた録音は録り直さない（起こすたびにすぐ落ちる録音のコマンドを、起こし続けないため） */
const RESTART_MIN_MS = 30_000;
/** 話せない古い形の録音のコマンドに止めるよう送ったあと、止まり終えるのを待つ上限と間 */
const INCOMPATIBLE_STOP_WAIT_MS = 60_000;
const INCOMPATIBLE_STOP_POLL_MS = 1000;
/** 録り直した所の行の区切りの番号（区切りの番号は 1 から。起動の resume が起こし始めた区切りに数えても、どの区切りとも重ならない） */
const NOT_A_SEGMENT = 0;

/** 止まった録音の様子（止まった理由は録音のコマンドが付けたものか、話せない古い録音のコマンドを Kickoff が止めた incompatible） */
export type StopState = Pick<RecorderState, "audio" | "elapsed_ms"> & { stop_reason: RecorderStopReason | typeof INCOMPATIBLE_STOP_REASON | null };

export interface RecoveryDeps extends StarterDeps {
  alerts: LiveAlerts;
  /** 会議の録音のフォルダ（区切りの置き場 <recorder_id>/ がある） */
  folder: string;
  /** 録音の様子を画面へ（SSE の meeting_recording。null は何もしない） */
  publishRow(row: RecordingRow | null): void;
  /** 残した状態を読めない録音の区切りを、ノートの隣のフォルダへ移す */
  keepSegments(row: RecordingRow): Promise<void>;
}

/** 録音のセッションが持つもの（つなぐ・起こす・止まった録音を渡すのはセッション） */
export interface RecoverySession {
  /** 止めたあとの続きへ渡した録音（二度渡さない） */
  finishing: Set<number>;
  protect(pid: number | null): void;
  notify(body: string): void;
  enqueue(row: RecordingRow, segment: RecorderSegment): void;
  finish(row: RecordingRow, state: StopState | null, quiet?: boolean): void;
  connect(): Promise<boolean>;
  /** それまでに並べた区切りを起こし終えるのを待つ */
  transcribed(id: number): Promise<void>;
}

export function createRecovery(d: RecoveryDeps, s: RecoverySession) {
  const { k, store } = d;
  /** つなごうとした録音のコマンドが、話せない古い形だった */
  let incompatible = false;

  const readState = (recorderId: string): Promise<ReadState> => readRecorderState(path.join(d.folder, recorderId, RECORDER_STATE_FILE));

  /** 残した状態を読めない録音: 区切りをノートの隣へ移して残し、続きは扱わない */
  async function giveUp(row: RecordingRow) {
    s.finishing.add(row.id);
    s.protect(null);
    if (row.recorder_id) d.alerts.forget(row.recorder_id);
    let error = "この録音の続きを扱えませんでした（音声は残しました）";
    try {
      await d.keepSegments(row);
    } catch (e) {
      k.log.warn(`会議の録音 ${row.id} の区切りをノートの隣に移せませんでした`, e);
      error = `この録音の続きを扱えませんでした（区切りは Kickoff のデータのフォルダに残っています: ${errorMessage(e)}）`;
    }
    d.publishRow(store.update(row.id, { state: "failed", error, ended_at: row.ended_at ?? k.clock.iso() }));
    s.notify(error);
    s.finishing.delete(row.id);
  }

  /** 話せない古い形の録音のコマンド: メインが止めるよう送ったので、止まり終える（まとめた音声を書き終える）のを待つ */
  async function waitIncompatibleStopped(recorderId: string): Promise<ReadState> {
    const deadline = k.clock.now() + INCOMPATIBLE_STOP_WAIT_MS;
    for (;;) {
      const read = await readState(recorderId);
      if (read.kind !== "state" || read.state.state === "stopped" || k.clock.now() >= deadline) return read;
      await k.clock.sleep(INCOMPATIBLE_STOP_POLL_MS);
    }
  }

  /** 録っている途中で落ちた録音の続きを、同じノートに録り直す（録れなかった時間はノートの行と知らせに出す） */
  async function restartAfterCrash(row: RecordingRow, state: RecorderState | null, recordedMs: number) {
    const lastAudio = row.audio_files[0];
    const lostMs = state ? k.clock.now() - (Date.parse(state.started_at) + state.elapsed_ms) : 0;
    const line = restartedLine((lastAudio?.offset_ms ?? 0) + recordedMs, lostMs);
    try {
      const next = await startContinuation(d, row, recordedMs);
      s.protect(next.pid);
      await s.connect();
      d.publishRow(next.row);
      s.notify(line.slice(1, -1));
      // 落ちた録音の残りの区切りを書き終えてから、録り直した所の行を置く（続きの行はこの行の後ろに足される）
      void s
        .transcribed(row.id)
        .then(() => d.writer.apply(next.row, { kind: "append", segment: NOT_A_SEGMENT, lines: [line] }))
        .catch((e: unknown) => k.log.warn("録り直した所の行を書けませんでした", e));
    } catch (e) {
      k.log.warn(`会議の録音 ${row.id} を録り直せませんでした`, e);
      s.notify(withContinueHint(`${stopReasonText("error")}（録り直せませんでした: ${errorMessage(e)}）`));
    }
  }

  /** 残した状態の区切り。録っている途中で落ちていれば、書きかけで状態に載っていない区切りもファイルから拾う */
  async function segmentsOf(row: RecordingRow, state: RecorderState | null): Promise<RecorderSegment[]> {
    if (!state || !row.recorder_id) return [];
    const listed = state.segments ?? [];
    return state.state === "recording" ? [...listed, ...(await unlistedSegments(path.join(d.folder, row.recorder_id), listed))] : listed;
  }

  return {
    readState,
    segmentsOf,
    giveUp,
    markIncompatible: () => void (incompatible = true),
    /**
     * つなげなかったとき: 録っているはずの録音は、状態のファイルで続きを決める（落ちて書けなかったなら、まとめから）。
     * restart は Kickoff が動いている間に落ちたとき（録っている途中で落ちていれば、同じノートの続きに録り直す）
     */
    async recoverWithoutLink(restart: boolean) {
      const row = store.current();
      if (!row?.recorder_id) return;
      const wasIncompatible = incompatible;
      incompatible = false;
      const read = wasIncompatible ? await waitIncompatibleStopped(row.recorder_id) : await readState(row.recorder_id);
      if (read.kind === "unreadable") return giveUp(row);
      const listed = read.kind === "state" ? read.state : null;
      const state = listed ? { ...listed, segments: await segmentsOf(row, listed) } : null;
      if (state) for (const segment of state.segments) s.enqueue(row, segment);
      if (wasIncompatible) return s.finish(row, { audio: state?.state === "stopped" ? state.audio : null, elapsed_ms: state?.elapsed_ms ?? 0, stop_reason: INCOMPATIBLE_STOP_REASON });
      if (state?.state === "stopped") return s.finish(row, state);
      const crashed = !state || state.state === "recording";
      const recordedMs = Math.max(0, ...(state?.segments ?? []).map((seg) => seg.end_ms));
      const again = restart && crashed && d.host !== null && recordedMs >= RESTART_MIN_MS;
      s.finish(row, { audio: null, elapsed_ms: state?.elapsed_ms ?? 0, stop_reason: state?.stop_reason ?? "error" }, again);
      if (again) await restartAfterCrash(row, state, recordedMs);
    },
  };
}
