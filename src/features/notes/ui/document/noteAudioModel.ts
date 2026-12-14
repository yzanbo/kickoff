// ノートの音声の時刻のリンク（[0:12:30](会議.m4a#t=750)）の読み方と、再生している所に当たる行（純粋な関数）。
// どのノートでも、音声のファイルへの #t= 付きのリンクは押すとすぐ再生のバーで鳴らし（ポップオーバーを出さない）、鳴っている発言の行を目立たせる
import { noteLinkTarget } from "./noteLinkTarget";

/** 再生のバーで鳴らす音声の拡張子 */
const AUDIO_EXTENSIONS = /\.(m4a|mp3|wav|aac|caf|aiff?|flac|ogg|opus)$/i;
/** #t= の秒（10ms まで書く。小数のない秒も読む） */
const TIME_FRAGMENT = /#t=(\d+(?:\.\d+)?)$/;

/** 時刻のリンクの行き先（audio は置き場のフォルダからの相対パス、ms は音声のファイルの頭から） */
export interface AudioMoment {
  audio: string;
  ms: number;
}

/** リンクの href が音声のファイルの #t= 付きなら、その行き先（notePath は開いているノートの相対パス。違えば null） */
export function audioMomentOf(href: string, notePath: string): AudioMoment | null {
  const raw = href.trim();
  const time = TIME_FRAGMENT.exec(raw);
  if (!time) return null;
  const target = noteLinkTarget(raw, notePath);
  if (target.kind !== "file" || !AUDIO_EXTENSIONS.test(target.path)) return null;
  return { audio: target.path, ms: Math.round(Number(time[1]) * 1000) };
}

/** 行の頭の時刻のリンク（[文](href) で始まる行。見出し・リストの印のあとでもよい） */
const LINE_LINK = /^\s*(?:[-*+]\s+|\d+[.)]\s+|>\s*)?\[[^\]]*\]\(<?([^)\s>]+)>?\)/;

/**
 * 鳴っている所に当たる行（1 から。なければ null）: その音声への時刻のリンクで始まる行のうち、時刻が ms 以下でいちばん遅いもの
 * （行は時刻の順とは限らない: 利用者が並べ替えても、鳴っている発言に当てる）
 */
export function playingLineOf(text: string, notePath: string, playing: AudioMoment): number | null {
  let best: { line: number; ms: number } | null = null;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = LINE_LINK.exec(lines[i]);
    if (!m) continue;
    const at = audioMomentOf(m[1], notePath);
    if (!at || at.audio !== playing.audio || at.ms > playing.ms) continue;
    if (!best || at.ms >= best.ms) best = { line: i + 1, ms: at.ms };
  }
  return best?.line ?? null;
}

/** 経過の秒を 0:12:30 の形にする（再生のバーの時刻。時は桁を詰めない） */
export function clockOf(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
