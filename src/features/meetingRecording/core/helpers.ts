// 停止のあとに流す補助コマンド: 話者分離（kickoff-diarizer）と、まとめずに止まった区切りを 1 本の .m4a にまとめる（kickoff-recorder merge）。
// どちらも Mac の中だけで動く（モデルは初めて分けるときに Hugging Face から落とし、データのフォルダの models/diarizer に置く）
import { runCommand } from "@/foundation/core/system/exec";
import { Invalid } from "@/foundation/core/errors";
import type { MeetingRecordingApp } from "@shared/meetingRecording/types";
import type { DiarTurn } from "./speakerModel";

/** 話者分離の頼み（audio は左右の .m4a、channel は 0 = マイク・1 = アプリの音。speakers は人数（null は任せる = Sortformer、数なら pyannote）。mute は外す時間（ms）） */
export interface DiarizeRequest {
  audio: string;
  channel: number;
  speakers: number | null;
  mute: [number, number][];
}

export type Diarize = (request: DiarizeRequest) => Promise<DiarTurn[]>;
export type MergeSegments = (folder: string) => Promise<{ audio: string; duration_ms: number }>;
/** まとめた音声（.m4a）の一部を、区切りと同じ形の CAF（16bit・左右）に書き出す（起こせなかった区切りを起こし直すため。時刻は音声の頭からの ms） */
export type ExtractAudio = (request: { audio: string; fromMs: number; toMs: number; out: string }) => Promise<void>;

/** 2 時間の録音を分けるのを待つ上限（初めてはモデルを落とす分も） */
const DIARIZE_TIMEOUT_MS = 90 * 60_000;
const MERGE_TIMEOUT_MS = 30 * 60_000;

/** 補助コマンドの引数（helpers.test と Swift の Options が同じ名前を使う） */
export function diarizerArgs(request: DiarizeRequest, modelsDir: string): string[] {
  return [
    "diarize",
    "--audio",
    request.audio,
    "--channel",
    String(request.channel),
    "--models",
    modelsDir,
    ...(request.speakers !== null ? ["--speakers", String(request.speakers)] : []),
    ...request.mute.flatMap(([s, e]) => ["--mute", `${Math.round(s)}-${Math.round(e)}`]),
  ];
}

/** 補助コマンドの答え（{"turns":[{"start_ms","end_ms","speaker"}]}）を読む */
export function parseDiarizerOutput(stdout: string): DiarTurn[] {
  const doc = JSON.parse(stdout.trim().split("\n").at(-1) ?? "{}") as { turns?: { start_ms?: unknown; end_ms?: unknown; speaker?: unknown }[] };
  return (doc.turns ?? []).flatMap((t) =>
    typeof t.start_ms === "number" && typeof t.end_ms === "number" && typeof t.speaker === "number" && t.end_ms > t.start_ms ? [{ startMs: t.start_ms, endMs: t.end_ms, speaker: t.speaker }] : [],
  );
}

const failure = (what: string) => (e: unknown) => {
  const stderr = String((e as { stderr?: unknown } | null)?.stderr ?? e).trim();
  throw new Invalid(`${what}に失敗しました${stderr ? `（${stderr.split("\n").at(-1)}）` : ""}`);
};

/** kickoff-diarizer で分ける（作れなかった Mac では helper が null = 話者を付けられない） */
export function helperDiarize(helper: string | null, modelsDir: string): Diarize {
  return async (request) => {
    if (!helper) throw new Invalid("この Kickoff には話者分離のコマンドがありません（Swift 6.2 より古い Mac で作ったため）");
    const out = await runCommand(helper, diarizerArgs(request, modelsDir), { timeout: DIARIZE_TIMEOUT_MS }).catch(failure("話者分離"));
    return parseDiarizerOutput(out);
  };
}

/** kickoff-recorder merge で区切りをまとめる（Mac の終了・眠りで、まとめずに止まった録音） */
export function helperMerge(helper: string | null): MergeSegments {
  return async (folder) => {
    if (!helper) throw new Invalid("会議の録音のコマンドがありません");
    const out = await runCommand(helper, ["merge", folder], { timeout: MERGE_TIMEOUT_MS }).catch(failure("音声のまとめ"));
    const doc = JSON.parse(out) as { audio?: unknown; duration_ms?: unknown };
    if (typeof doc.audio !== "string" || typeof doc.duration_ms !== "number") throw new Invalid("音声のまとめの答えを読めません");
    return { audio: doc.audio, duration_ms: doc.duration_ms };
  };
}

/** 書き出しを待つ上限（区切りは 30 秒ほどなので、すぐ済む） */
const EXTRACT_TIMEOUT_MS = 60_000;

/** kickoff-recorder extract で書き出す（区切りを消したあとなので、まとめた音声から取る） */
export function helperExtract(helper: string | null): ExtractAudio {
  return async (r) => {
    if (!helper) throw new Invalid("会議の録音のコマンドがありません");
    await runCommand(helper, ["extract", r.audio, "--from", String(Math.round(r.fromMs)), "--to", String(Math.round(r.toMs)), "--out", r.out], { timeout: EXTRACT_TIMEOUT_MS }).catch(
      failure("音声の書き出し"),
    );
  };
}

/** アプリの一覧を待つ上限（NSWorkspace を読むだけなので、すぐ返る） */
const APPS_TIMEOUT_MS = 10_000;

/** kickoff-recorder apps の答え（{"apps":[{"bundle_id","name"}]}）を読む（形の合わない行は捨て、名前の順に並べる） */
export function parseAppsOutput(stdout: string): MeetingRecordingApp[] {
  const doc = JSON.parse(stdout) as { apps?: { bundle_id?: unknown; name?: unknown }[] };
  const apps = (doc.apps ?? []).flatMap((a) => (typeof a.bundle_id === "string" && a.bundle_id && typeof a.name === "string" && a.name ? [{ bundle_id: a.bundle_id, name: a.name }] : []));
  return apps.sort((a, b) => a.name.localeCompare(b.name, "ja"));
}

/** kickoff-recorder apps で、録る音に選べるアプリを聞く（コマンドがない・聞けなければ空。音を選ぶ画面は「Mac の音すべて」「なし」だけになる） */
export function helperApps(helper: string | null): () => Promise<MeetingRecordingApp[]> {
  return async () => {
    if (!helper) return [];
    return runCommand(helper, ["apps"], { timeout: APPS_TIMEOUT_MS }).then(parseAppsOutput, () => []);
  };
}

/**
 * Darwin のリリース（os.release()。null は Mac でない）から、この Mac で使えるもの。録音はプロセスのタップが入った macOS 14.2（Darwin 23.2）以上、
 * 人数を入れて分け直す（pyannote の道）は macOS 14 で落ちる不具合があるので macOS 15（Darwin 24）以上
 */
export function macSupport(darwinRelease: string | null): { record: boolean; recount: boolean } {
  const [major = 0, minor = 0] = (darwinRelease ?? "").split(".").map((n) => Number.parseInt(n, 10) || 0);
  const atLeast = (m: number, n: number) => darwinRelease !== null && (major > m || (major === m && minor >= n));
  return { record: atLeast(23, 2), recount: atLeast(24, 0) };
}
