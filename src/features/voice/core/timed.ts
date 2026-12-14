// 時刻付きの文字起こし（会議の録音が区切りごとに使う）。チャット欄の音声入力（時刻なしの 1 回きり）とは別の形で、
// whisper-cli は語ごとの時刻（-ojf）、macOS の音声認識は補助コマンドの transcribe-timed の時間の範囲を読む
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runCommand } from "@/foundation/core/system/exec";
import { Invalid } from "@/foundation/core/errors";
import { commandFailure, ffmpegArgs } from "./local";

/** 時刻付きの文字起こしの 1 語（時刻はファイルの頭からのミリ秒） */
export interface TimedToken {
  startMs: number;
  endMs: number;
  text: string;
}

/** 時刻付きの文字起こしの 1 発言（文字起こしが返すひとまとまり。text は語をつないだもの） */
export interface TimedSegment extends TimedToken {
  tokens: TimedToken[];
}

/** 区切り 1 つの文字起こしを打ち切るまでの時間（区切りは 30 秒まで。初めて使う言語は macOS がモデルを落とすのを待つ） */
const TIMEOUT_MS = 10 * 60_000;

/** whisper の特別な語（[_BEG_]・[_TT_100] など。文ではない） */
const SPECIAL_TOKEN = /^\[_[A-Z]+_?\d*\]$/;

/** 無音・音楽などのときに whisper が出す印（文ではない。local.ts の joinSegments と同じ印） */
const NOISE_MARK = /\[(BLANK_AUDIO|MUSIC|NOISE|SILENCE)\]|\((音楽|拍手|笑)\)/gi;

/**
 * whisper-cli の引数: 語ごとの時刻つきの JSON（-ojf）を outBase.json に書く。途中経過は出さない。
 * dtw があれば語の時刻を声に合わせる（--dtw。ふつうの語の時刻は声より 2〜3 秒早く出ることがあり、行の話者が前の人になるため）。
 * whisper-cli は flash attention のままだと --dtw を黙って無視するので、そのときは切る（-nfa）
 */
export const whisperTimedArgs = (opts: { model: string; wav: string; language: string; outBase: string; threads: number; dtw: string | null }) => [
  "-m",
  opts.model,
  "-f",
  opts.wav,
  "-l",
  opts.language,
  "-t",
  String(opts.threads),
  "-np",
  "-ojf",
  "-of",
  opts.outBase,
  ...(opts.dtw ? ["--dtw", opts.dtw, "-nfa"] : []),
];

interface WhisperJson {
  transcription?: { offsets?: { from?: number; to?: number }; tokens?: { text?: string; offsets?: { from?: number; to?: number }; t_dtw?: number }[] }[];
}

/** UTF-8 として読み切れるか（字の途中で切れていれば false） */
function completeUtf8(bytes: Buffer): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * whisper-cli の -ojf の出力を発言の並びにする。whisper は語を字の途中（UTF-8 のバイトの途中）で分けることがあり、そのまま UTF-8 で読むと
 * 字が化けるので、ファイルをバイトのまま（latin1）読み、字が切れている語は次の語とつないで 1 語にする（時刻は最初の語の始めから最後の語の終わり）。
 * 語の時刻を声に合わせてあれば（t_dtw。10 ミリ秒の単位で、-1 はなし）それを語の始めにし、長さはふつうの時刻の語の長さのまま、
 * 次の語の始め（最後の語は発言の終わり）を超えないようにする（発言の終わりの無音まで延ばすと、最後の語が次の人の区間に入るため）
 */
export function parseWhisperTimed(raw: Buffer): TimedSegment[] {
  const doc = JSON.parse(raw.toString("latin1")) as WhisperJson;
  const segments: TimedSegment[] = [];
  for (const seg of doc.transcription ?? []) {
    const tokens: TimedToken[] = [];
    const aligned = (seg.tokens ?? []).some((tok) => (tok.t_dtw ?? -1) >= 0 && !SPECIAL_TOKEN.test(tok.text ?? ""));
    let pending: { bytes: Buffer; startMs: number; endMs: number } | null = null;
    for (const tok of seg.tokens ?? []) {
      const latin = tok.text ?? "";
      if (SPECIAL_TOKEN.test(latin)) continue;
      const bytes = Buffer.from(latin, "latin1");
      const startMs = aligned && (tok.t_dtw ?? -1) >= 0 ? tok.t_dtw! * 10 : (tok.offsets?.from ?? 0);
      const ownMs = Math.max(0, (tok.offsets?.to ?? 0) - (tok.offsets?.from ?? 0));
      const endMs = aligned ? startMs + ownMs : (tok.offsets?.to ?? startMs);
      pending = pending ? { bytes: Buffer.concat([pending.bytes, bytes]), startMs: pending.startMs, endMs } : { bytes, startMs, endMs };
      if (!completeUtf8(pending.bytes)) continue;
      tokens.push({ startMs: pending.startMs, endMs: pending.endMs, text: pending.bytes.toString("utf8") });
      pending = null;
    }
    // 最後まで字が切れたまま（壊れた出力）なら、化けた字のまま残す（文を落とさない）
    if (pending) tokens.push({ startMs: pending.startMs, endMs: pending.endMs, text: pending.bytes.toString("utf8") });
    const segEndMs = seg.offsets?.to;
    if (aligned) {
      // 語の終わりは次の語の始め（最後の語は発言の終わり）まで。時刻が戻る語は始めにそろえる
      for (let i = 0; i < tokens.length; i++) {
        const limit = tokens[i + 1]?.startMs ?? segEndMs ?? tokens[i].endMs;
        tokens[i].endMs = Math.max(tokens[i].startMs, Math.min(tokens[i].endMs, limit));
      }
    }
    const kept = tokens.map((t) => ({ ...t, text: t.text.replace(NOISE_MARK, "") })).filter((t) => t.text.trim());
    const text = kept.map((t) => t.text).join("").trim();
    if (!text) continue;
    const startMs = aligned ? kept[0].startMs : (seg.offsets?.from ?? kept[0].startMs);
    const endMs = aligned ? Math.max(segEndMs ?? 0, kept.at(-1)!.endMs) : (segEndMs ?? kept.at(-1)!.endMs);
    segments.push({ startMs, endMs, text, tokens: kept });
  }
  return segments;
}

interface SpeechJson {
  segments?: { start?: number; end?: number; text?: string; tokens?: { start?: number; end?: number; text?: string }[] }[];
}

const toMs = (seconds: number | undefined) => Math.round((seconds ?? 0) * 1000);

/** 補助コマンド kickoff-speech の transcribe-timed の出力（秒の JSON）を発言の並びにする */
export function parseSpeechTimed(output: string): TimedSegment[] {
  const doc = JSON.parse(output) as SpeechJson;
  return (doc.segments ?? [])
    .map((seg) => ({
      startMs: toMs(seg.start),
      endMs: toMs(seg.end),
      text: (seg.text ?? "").trim(),
      tokens: (seg.tokens ?? []).filter((t) => (t.text ?? "").trim()).map((t) => ({ startMs: toMs(t.start), endMs: toMs(t.end), text: t.text ?? "" })),
    }))
    .filter((seg) => seg.text);
}

/** この Mac の whisper-cli で、ファイルを時刻付きで起こす（ffmpeg で 16kHz の wav にしてから。一時ファイルは必ず消す）。失敗したら 400 */
export async function transcribeLocalTimed(file: string, opts: { whisper: string; ffmpeg: string; model: string; language: string; dtw: string | null }): Promise<TimedSegment[]> {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kickoff-timed-"));
  try {
    const wav = path.join(dir, "audio.wav");
    const outBase = path.join(dir, "result");
    await runCommand(opts.ffmpeg, ffmpegArgs(file, wav), { timeout: TIMEOUT_MS }).catch((e: unknown) => {
      throw new Invalid(commandFailure("ffmpeg", e));
    });
    const threads = Math.max(1, Math.min(8, os.availableParallelism() - 2));
    await runCommand(opts.whisper, whisperTimedArgs({ model: opts.model, wav, language: opts.language, outBase, threads, dtw: opts.dtw }), { timeout: TIMEOUT_MS }).catch((e: unknown) => {
      throw new Invalid(commandFailure("whisper-cli", e));
    });
    return parseWhisperTimed(await fs.promises.readFile(`${outBase}.json`));
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

/** macOS の音声認識で、ファイルを時刻付きで起こす（m4a・caf・wav はそのまま読める）。失敗したら 400 */
export async function transcribeMacosTimed(file: string, opts: { helper: string; language: string }): Promise<TimedSegment[]> {
  const output = await runCommand(opts.helper, ["transcribe-timed", opts.language, file], { timeout: TIMEOUT_MS }).catch((e: unknown) => {
    throw new Invalid(commandFailure("macOS の音声認識", e));
  });
  return parseSpeechTimed(output);
}
