// 停止のあとの話者分離: 音声（左右の .m4a）を側ごとに分け、行ごとに話者を当てて、ノートに「話者 1: 」を差し込む操作にする。
// 側ごとに分けるのは、Sortformer が声の特徴を出さず、左右で同じ人をまとめられないため。マイクの側では、二重として消した時間（スピーカーの声）を外す
import { formatTimedLine, lineKey } from "@shared/meetingRecording/transcript";
import type { MeetingNoteOp } from "@shared/meetingRecording/noteOps";
import type { Diarize } from "./helpers";
import { assignSpeakers, labelTurns, renumberByUse, type DiarTurn } from "./speakerModel";
import type { AppendMeta, RecordingRow, StoredSpeakers } from "./store";
import { SIDE_CHANNEL, type RecordingSide } from "./transcriptModel";

export interface SpeakerPlan {
  ops: MeetingNoteOp[];
  speakers: StoredSpeakers;
}

/**
 * 分けた区間から、ノートへの操作と話者の情報を作る（純粋）。names は前に付けた名前（同じ番号の話者に残す）、previous は前に分けた結果
 * （前に付けた「名前: 」を置き換えるため。初めてなら null）
 */
export function planSpeakers(input: {
  metas: readonly AppendMeta[];
  turns: { mic: DiarTurn[]; app: DiarTurn[] };
  clockOffsetOf: (audio: string) => number;
  previous: StoredSpeakers | null;
  counts: StoredSpeakers["counts"];
}): SpeakerPlan {
  const first = labelTurns(input.turns);
  // ノートに出てくる順（行の時刻の順）に番号を振り直す
  const lines = input.metas.flatMap((m) => m.utterances.map((u) => ({ u, at: u.startMs + input.clockOffsetOf(m.audio) }))).sort((a, b) => a.at - b.at);
  const used = lines.flatMap(({ u }) => assignSpeakers(u, first.turns[u.side]).map((p) => p.speaker)).filter((l): l is string => l !== null);
  const { turns: labeled, labels } = renumberByUse(first, used);
  const oldNames = input.previous?.names ?? {};
  const names = Object.fromEntries(Object.entries(oldNames).filter(([label]) => labels.includes(label)));
  const shown = (label: string | null, from: Record<string, string>) => (label === null ? null : (from[label] ?? label));
  const ops: MeetingNoteOp[] = [];
  const entries: Extract<MeetingNoteOp, { kind: "speaker" }>["entries"] = [];
  const assigned: Record<string, string> = {};
  for (const meta of input.metas) {
    const offset = input.clockOffsetOf(meta.audio);
    for (const u of meta.utterances) {
      const key = lineKey(meta.audio, u.startMs);
      const previous = shown(input.previous?.assigned[key] ?? null, oldNames);
      const parts = assignSpeakers(u, labeled[u.side]);
      if (parts.length > 1) {
        // 行を分ける（元の行が利用者に直されていなければ。直されていれば分けずに先頭の話者だけを付ける）
        const line = (p: { startMs: number; speaker: string | null; text: string }) =>
          formatTimedLine({ audio: meta.audio, fileMs: p.startMs, clockMs: p.startMs + offset, speaker: shown(p.speaker, names), text: p.text });
        const before = formatTimedLine({ audio: meta.audio, fileMs: u.startMs, clockMs: u.startMs + offset, speaker: previous, text: u.text });
        ops.push({ kind: "replace", expect: [before], lines: parts.map(line) });
        for (const p of parts.slice(1)) if (p.speaker) assigned[lineKey(meta.audio, p.startMs)] = p.speaker;
      }
      const first = parts[0].speaker;
      if (first === null) continue;
      assigned[key] = first;
      entries.push({ key, speaker: shown(first, names)!, previous });
    }
  }
  if (entries.length > 0) ops.push({ kind: "speaker", entries });
  // 声の見本: 話者ごとのいちばん長い区間の頭
  const samples: Record<string, number> = {};
  const longest: Record<string, number> = {};
  for (const t of [...labeled.mic, ...labeled.app]) {
    if ((longest[t.label] ?? -1) < t.endMs - t.startMs) {
      longest[t.label] = t.endMs - t.startMs;
      samples[t.label] = t.startMs;
    }
  }
  return { ops, speakers: { labels, names, samples, counts: input.counts, turns: input.turns, assigned } };
}

/**
 * 側ごとに分ける。1 回の録音は 1 本の音声なので、分けるのは録音の音声（audio_files の先頭）だけ
 * （「続きを録る」の音声は別の録音の行になり、その録音で分ける。行の時刻は offset_ms を足す）
 */
export async function diarizeSides(
  diarize: Diarize,
  row: RecordingRow,
  metas: readonly AppendMeta[],
  audioPathOf: (name: string) => string,
  counts: StoredSpeakers["counts"],
): Promise<{ mic: DiarTurn[]; app: DiarTurn[] }> {
  const sides: RecordingSide[] = row.source.kind === "none" ? ["mic"] : ["mic", "app"];
  const out: { mic: DiarTurn[]; app: DiarTurn[] } = { mic: [], app: [] };
  const file = row.audio_files[0];
  if (!file) return out;
  for (const side of sides) {
    const mute = side === "mic" ? metas.filter((m) => m.audio === file.name).flatMap((m) => m.dropped) : [];
    out[side] = await diarize({ audio: audioPathOf(file.name), channel: SIDE_CHANNEL[side], speakers: counts[side], mute });
  }
  return out;
}
