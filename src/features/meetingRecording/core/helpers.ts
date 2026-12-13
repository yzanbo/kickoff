// 停止のあとに流す補助コマンド: 話者分離（kickoff-diarizer）と、まとめずに止まった区切りを 1 本の .m4a にまとめる（kickoff-recorder merge）。
// どちらも Mac の中だけで動く（モデルは初めて分けるときに Hugging Face から落とし、データのフォルダの models/diarizer に置く）
import { runCommand } from "@/foundation/core/system/exec";
import { Invalid } from "@/foundation/core/errors";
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
