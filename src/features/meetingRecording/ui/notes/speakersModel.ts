// 「話者の名前」の欄の計算（純粋な関数）: 欄の初めの値・送る名前・人数の欄の読み方・声の見本の時刻
import type { MeetingRecordingSummary } from "@shared/meetingRecording/types";
import { audioPathFor } from "@shared/meetingRecording/transcript";

/** 録音が分かれたノートの、録音の見出し（index は古い順の番号。音声の名前「-続き2」と同じ数え方） */
export const recordingHeading = (index: number) => (index === 0 ? "はじめの録音" : `続き ${index + 1}`);

/** 欄の初めの値（付けた名前。なければ空） */
export const initialNames = (r: MeetingRecordingSummary): Record<string, string> =>
  Object.fromEntries((r.speakers?.labels ?? []).map((l) => [l, r.speakers?.names[l] ?? ""]));

/** 送る名前（前後の空白を落とす。空はコアが外す） */
export const namesToSave = (labels: readonly string[], inputs: Record<string, string>): Record<string, string> =>
  Object.fromEntries(labels.map((l) => [l, (inputs[l] ?? "").trim()]));

/** 人数の欄（空は任せる = null。1〜20 の整数でなければ invalid） */
export function readCount(text: string): number | null | "invalid" {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d+$/.test(t)) return "invalid";
  const n = Number(t);
  return n >= 1 && n <= 20 ? n : "invalid";
}

/** 声の見本（話者を分けた 1 本目の音声の、置き場のフォルダからのパスと ms。見本がなければ null） */
export function sampleOf(r: MeetingRecordingSummary, label: string): { audio: string; ms: number } | null {
  const ms = r.speakers?.samples[label];
  const file = r.audio_files[0];
  if (ms === undefined || !file) return null;
  return { audio: audioPathFor(r.note_path, file.name), ms };
}
