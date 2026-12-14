// 録音のコマンドが残した状態のファイル（<id のフォルダ>/recorder.json）を読む。つなげないとき（落ちた・止まったあと・コアを作り直したあと）に、
// 続き（まとめ・残りの文字起こし）を決めるのに使う。読めるのは今の形と 1 つ前の形まで（A67。それより新しい・古い・壊れたものは unreadable）
import fs from "node:fs/promises";
import path from "node:path";
import { RECORDER_STATE_FORMAT, type RecorderSegment, type RecorderState } from "@shared/meetingRecording/recorderProtocol";
import { readCafHeader } from "./caf";

/** state = 読めた（始められなかった failed は id などを持たない）/ missing = ファイルがない（書く前に落ちた・片付けた）/ unreadable = 形が違う・壊れている（続きを扱えない） */
export type ReadState = { kind: "state"; state: RecorderState } | { kind: "missing" } | { kind: "unreadable" };

/** 状態のファイルの形のバージョンを読めるか（今の形と 1 つ前まで） */
export const canReadStateFormat = (format: unknown): boolean =>
  typeof format === "number" && Number.isInteger(format) && format >= Math.max(1, RECORDER_STATE_FORMAT - 1) && format <= RECORDER_STATE_FORMAT;

/** 中身を読む（純粋。テストが形ごとに確かめる） */
export function parseRecorderState(text: string): ReadState {
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return { kind: "unreadable" };
    const state = value as RecorderState;
    if (!canReadStateFormat(state.format) || typeof state.state !== "string") return { kind: "unreadable" };
    return { kind: "state", state };
  } catch {
    return { kind: "unreadable" };
  }
}

export async function readRecorderState(file: string): Promise<ReadState> {
  // 読めない（ない・フォルダごと片付けた）ときは、書く前に落ちたのと同じに扱う
  const text = await fs.readFile(file, "utf8").catch(() => null);
  return text === null ? { kind: "missing" } : parseRecorderState(text);
}

/**
 * 落ちた録音で、状態に載っていない区切り（閉じる前に落ちた書きかけ）をファイルから拾い、載っている区切りの後ろに長さの順につなぐ。
 * 話し声の範囲は録音のコマンドしか知らないので、区切り全体を話し声とみなす（拾わないと、その時間が文字にならず、続きの時刻も前の音声と重なる）
 */
export async function unlistedSegments(folder: string, listed: readonly RecorderSegment[]): Promise<RecorderSegment[]> {
  const known = new Set(listed.map((s) => s.file));
  const names = (await fs.readdir(folder).catch(() => [] as string[])).filter((n) => /^seg-\d+\.caf$/.test(n) && !known.has(n)).sort();
  let at = Math.max(0, ...listed.map((s) => s.end_ms));
  const out: RecorderSegment[] = [];
  for (const file of names) {
    const caf = await fs
      .readFile(path.join(folder, file))
      .then(readCafHeader)
      .catch(() => null);
    if (!caf) continue;
    const length = Math.floor((caf.dataBytes / caf.bytesPerFrame / caf.sampleRate) * 1000);
    if (length <= 0) continue;
    const whole: [number, number][] = [[0, length]];
    out.push({ index: Number(file.slice(4, -4)), file, start_ms: at, end_ms: at + length, speech: { mic: whole, app: caf.channels > 1 ? whole : null } });
    at += length;
  }
  return out;
}
