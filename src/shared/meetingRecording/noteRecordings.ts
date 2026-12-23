// 1 つのノートを書いた録音（続きを録ると 2 つ以上になる）から、いまの様子を 1 つに決める（純粋な関数）。
// コアの待つ動きと、画面の上の行・一覧の印・入力欄の案内が同じ関数を読むので、互いに食い違わない
import type { MeetingRecordingSummary } from "./types";

type Work = Pick<MeetingRecordingSummary, "state"> & { audio_files: readonly { duration_ms: number | null }[] };

/** 止めたあとの続き（saving = 音声の保存と残りの文字 / analyzing = 話者の分析 / retranscribing = 文字の起こし直し） */
type AfterStopWork = "saving" | "analyzing" | "retranscribing";

/** 止めたあとの続きの種類（続きの途中でなければ null）。起こし直しは音声を置いたあとなので、processing でも音声の長さが分かっている */
export function afterStopWork(r: Work): AfterStopWork | null {
  if (r.state === "diarizing") return "analyzing";
  if (r.state !== "processing") return null;
  return r.audio_files[0]?.duration_ms != null ? "retranscribing" : "saving";
}

/** そのノートの様子を表す録音（新しい順に渡す）: 録っている → 止めたあとの続きの途中 → いちばん新しい */
export function leadRecording<T extends Work>(newestFirst: readonly T[]): T | null {
  return newestFirst.find((r) => r.state === "recording") ?? newestFirst.find((r) => afterStopWork(r) !== null) ?? newestFirst[0] ?? null;
}

/**
 * ノートのチャットに送る指示を待たせる間の「〇〇が終わったら」までの文（待たせなければ null）。止めたあとの続きの途中の録音が 1 つでもあれば待つ
 * （文字と話者がそろう前のノートを読ませないため）。録っている間は待たせない
 */
export function noteWaitText(recordings: readonly Work[]): string | null {
  const works = recordings.map(afterStopWork).filter((w) => w !== null);
  if (works.length === 0) return null;
  return works.every((w) => w === "retranscribing") ? "文字の起こし直しが終わったら" : "話者の分析が終わったら";
}
