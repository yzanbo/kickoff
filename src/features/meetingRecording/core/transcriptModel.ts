// 区切りのつなぎ: 区切りごと・側ごとに起こした発言を、録音の頭からの時刻にそろえて 1 つの並びにし、ノートの行にする。
// 区切りは録音のコマンドが無音の所で切るので、発言は区切りをまたがない（またがる長さの発言は、切る前に 30 秒で切られた所で分かれる）
import { formatTimedLine, untranscribedLine } from "@shared/meetingRecording/transcript";
import type { TimedSegment } from "@/features/voice/core/index";

/** マイクの側（左）とアプリの音の側（右） */
export type RecordingSide = "mic" | "app";
export const SIDE_CHANNEL: Record<RecordingSide, number> = { mic: 0, app: 1 };

export type TimedToken = TimedSegment["tokens"][number];

/** 1 発言（時刻は録音の頭からのミリ秒） */
export interface Utterance {
  side: RecordingSide;
  startMs: number;
  endMs: number;
  text: string;
  tokens: TimedToken[];
}

/** 区切りの頭と尾の話し声のない所を落とした範囲（区切りのファイルの頭からの ms）。話し声がなければ null（起こさない） */
export function speechWindow(speech: readonly (readonly [number, number])[], lengthMs: number, padMs = 300): [number, number] | null {
  const ranges = speech.filter(([s, e]) => e > s);
  if (ranges.length === 0) return null;
  const from = Math.max(0, Math.min(...ranges.map(([s]) => s)) - padMs);
  const to = Math.min(lengthMs, Math.max(...ranges.map(([, e]) => e)) + padMs);
  return to > from ? [from, to] : null;
}

/** 書き出した一部を起こした発言を、録音の頭からの時刻にする（offsetMs = 録音の頭から、書き出した一部の頭まで） */
export function utterancesOf(side: RecordingSide, segments: readonly TimedSegment[], offsetMs: number): Utterance[] {
  return segments.map((s) => ({
    side,
    startMs: s.startMs + offsetMs,
    endMs: s.endMs + offsetMs,
    text: s.text,
    tokens: s.tokens.map((t) => ({ ...t, startMs: t.startMs + offsetMs, endMs: t.endMs + offsetMs })),
  }));
}

/** 左右の発言を時刻の順に並べる（同じ時刻ならマイクの側を先に。並べ替えても同じ順になるように） */
export const orderUtterances = (list: readonly Utterance[]) =>
  [...list].sort((a, b) => a.startMs - b.startMs || (a.side === b.side ? a.endMs - b.endMs : a.side === "mic" ? -1 : 1));

/** 行に書く場所: 音声のファイル（ノートからの相対）と、その頭が録音の頭からどこか、ノート全体の経過では前の音声の長さをいくつ足すか */
export interface LinePlace {
  audio: string;
  /** ノート全体の経過で、この音声の頭がどこか（1 本目は 0。「続きを録る」の音声は前の音声の長さを足した所。リンクの #t= は音声の頭から数える） */
  clockOffsetMs: number;
}

/** 発言をノートの行にする（話者はまだ付けない） */
export const noteLinesOf = (utterances: readonly Utterance[], place: LinePlace) =>
  utterances.map((u) => formatTimedLine({ audio: place.audio, fileMs: u.startMs, clockMs: u.startMs + place.clockOffsetMs, speaker: null, text: u.text }));

/** 起こせなかった区切りの行（時刻はノート全体の経過） */
export const untranscribedLineOf = (segment: { start_ms: number; end_ms: number }, place: LinePlace) =>
  untranscribedLine(segment.start_ms + place.clockOffsetMs, segment.end_ms + place.clockOffsetMs);
