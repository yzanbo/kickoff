// 録音のコマンドが残した状態のファイル（<id のフォルダ>/recorder.json）を読む。つなげないとき（落ちた・止まったあと・コアを作り直したあと）に、
// 続き（まとめ・残りの文字起こし）を決めるのに使う。読めるのは今の形と 1 つ前の形まで（A67。それより新しい・古い・壊れたものは unreadable）
import fs from "node:fs/promises";
import { RECORDER_STATE_FORMAT, type RecorderState } from "@shared/meetingRecording/recorderProtocol";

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
