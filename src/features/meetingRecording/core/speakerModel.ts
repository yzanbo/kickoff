// 話者の当て方: 話者分離（側ごと）の区間を整え、番号をマイクの側から 1 つの並びにし、行ごとに話者を 1 人付ける。
// Sortformer は細切れの区間を出すので、MIN_TURN_MS より短い区間は前後の長いほうの話者にまとめる。1 行には重なりがいちばん長い話者を付け、
// 語の時刻で見て、別の話者が MIN_RUN_MS 以上続くときだけ、その所で行を分ける（短い相づちで行を切り刻まないため）
import type { RecordingSide, TimedToken, Utterance } from "./transcriptModel";

const MIN_TURN_MS = 500;
const MIN_RUN_MS = 1000;
/** 隣の区間として扱う隙間（これより離れた短い区間は、短い返しとしてそのまま残す） */
const NEIGHBOR_GAP_MS = 500;

/** 話者分離の区間（speaker は補助コマンドが返す側ごとの番号） */
export interface DiarTurn {
  startMs: number;
  endMs: number;
  speaker: number;
}

/** 名前を付けた区間（label は「話者 1」など、側をまたいだ 1 つの並び） */
export interface LabeledTurn {
  startMs: number;
  endMs: number;
  label: string;
}

export const speakerLabel = (n: number) => `話者 ${n}`;

const len = (t: { startMs: number; endMs: number }) => t.endMs - t.startMs;

/** 同じ話者の近い区間をつなぐ */
function mergeAdjacent(turns: DiarTurn[]): DiarTurn[] {
  const out: DiarTurn[] = [];
  for (const t of turns) {
    const last = out.at(-1);
    if (last && last.speaker === t.speaker && t.startMs - last.endMs <= NEIGHBOR_GAP_MS) last.endMs = Math.max(last.endMs, t.endMs);
    else out.push({ ...t });
  }
  return out;
}

/** 短い区間を、隣り合う前後の長いほうの話者にまとめる（同じ長さなら前） */
export function smoothTurns(turns: readonly DiarTurn[]): DiarTurn[] {
  let list = mergeAdjacent([...turns].sort((a, b) => a.startMs - b.startMs));
  for (;;) {
    const i = list.findIndex((t, j) => {
      if (len(t) >= MIN_TURN_MS) return false;
      const prev = list[j - 1];
      const next = list[j + 1];
      return (prev !== undefined && t.startMs - prev.endMs <= NEIGHBOR_GAP_MS) || (next !== undefined && next.startMs - t.endMs <= NEIGHBOR_GAP_MS);
    });
    if (i < 0) return list;
    const prev = list[i - 1] && list[i].startMs - list[i - 1].endMs <= NEIGHBOR_GAP_MS ? list[i - 1] : undefined;
    const next = list[i + 1] && list[i + 1].startMs - list[i].endMs <= NEIGHBOR_GAP_MS ? list[i + 1] : undefined;
    const into = prev && (!next || len(prev) >= len(next)) ? prev : next!;
    list[i] = { ...list[i], speaker: into.speaker };
    list = mergeAdjacent(list);
  }
}

/** 側ごとの区間を整えて番号を付ける（マイクの側 1〜 を出てきた順、続けてアプリの側）。左右で同じ人はまとめない（声の特徴を比べないため） */
export function labelTurns(sides: Partial<Record<RecordingSide, readonly DiarTurn[]>>): { turns: Record<RecordingSide, LabeledTurn[]>; labels: string[] } {
  const labels: string[] = [];
  const turns: Record<RecordingSide, LabeledTurn[]> = { mic: [], app: [] };
  for (const side of ["mic", "app"] as const) {
    const order = new Map<number, string>();
    for (const t of smoothTurns(sides[side] ?? [])) {
      let label = order.get(t.speaker);
      if (!label) {
        label = speakerLabel(labels.length + 1);
        labels.push(label);
        order.set(t.speaker, label);
      }
      turns[side].push({ startMs: t.startMs, endMs: t.endMs, label });
    }
  }
  return { turns, labels };
}

/**
 * 番号を、ノートに出てくる順（used は行の時刻の順に並べた話者）に振り直す。行に出てこない話者は後ろに回す
 * （マイクの側の話者が二重として消えると、ノートが「話者 3」から始まって見えるため）
 */
export function renumberByUse(
  labeled: { turns: Record<RecordingSide, LabeledTurn[]>; labels: string[] },
  used: readonly string[],
): { turns: Record<RecordingSide, LabeledTurn[]>; labels: string[] } {
  const order = [...new Set([...used.filter((l) => labeled.labels.includes(l)), ...labeled.labels])];
  const map = new Map(order.map((old, i) => [old, speakerLabel(i + 1)]));
  const relabel = (list: LabeledTurn[]) => list.map((t) => ({ ...t, label: map.get(t.label) ?? t.label }));
  return { turns: { mic: relabel(labeled.turns.mic), app: relabel(labeled.turns.app) }, labels: order.map((l) => map.get(l)!) };
}

/** 範囲といちばん長く重なる話者（重ならなければ null） */
export function dominantLabel(turns: readonly LabeledTurn[], startMs: number, endMs: number): string | null {
  const total = new Map<string, number>();
  for (const t of turns) {
    const overlap = Math.min(endMs, t.endMs) - Math.max(startMs, t.startMs);
    if (overlap > 0) total.set(t.label, (total.get(t.label) ?? 0) + overlap);
  }
  let best: string | null = null;
  let bestMs = 0;
  for (const [label, ms] of total) if (ms > bestMs) [best, bestMs] = [label, ms];
  return best;
}

/** 話者を付けた行の一部（分けないときは 1 つ） */
export interface SpeakerPart {
  startMs: number;
  endMs: number;
  text: string;
  speaker: string | null;
}

interface Run {
  speaker: string | null;
  tokens: TimedToken[];
}

const runLength = (r: Run) => r.tokens.at(-1)!.endMs - r.tokens[0].startMs;

/** 句読点・記号だけの語（声の時刻があいまいで、話者を決める手がかりにならない） */
const MARK_ONLY = /^[\p{P}\p{S}\s]+$/u;

/** 同じ話者の続きをまとめる */
function joinRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out.at(-1);
    if (last && last.speaker === r.speaker) last.tokens.push(...r.tokens);
    else out.push({ speaker: r.speaker, tokens: [...r.tokens] });
  }
  return out;
}

/** 1 行に話者を当てる。語の時刻で MIN_RUN_MS 以上続く別の話者がいれば、その所で行を分ける */
export function assignSpeakers(u: Utterance, turns: readonly LabeledTurn[]): SpeakerPart[] {
  const whole: SpeakerPart = { startMs: u.startMs, endMs: u.endMs, text: u.text, speaker: dominantLabel(turns, u.startMs, u.endMs) };
  if (u.tokens.length < 2) return [whole];
  // 語ごとの話者（重ならない語・句読点だけの語は前の語と同じ話者。行の終わりの「。」だけが次の人の行にならないように）
  let runs: Run[] = [];
  let current: string | null = null;
  for (const t of u.tokens) {
    if (current === null || !MARK_ONLY.test(t.text)) current = dominantLabel(turns, t.startMs, Math.max(t.endMs, t.startMs + 1)) ?? current;
    runs.push({ speaker: current, tokens: [t] });
  }
  runs = joinRuns(runs);
  // 短い続きは前（先頭なら次）にまとめる。長い続きだけが残るまで繰り返す
  for (;;) {
    if (runs.length < 2) break;
    const i = runs.findIndex((r) => runLength(r) < MIN_RUN_MS);
    if (i < 0) break;
    const into = i > 0 ? i - 1 : 1;
    runs[into] = i > into ? { speaker: runs[into].speaker, tokens: [...runs[into].tokens, ...runs[i].tokens] } : { speaker: runs[into].speaker, tokens: [...runs[i].tokens, ...runs[into].tokens] };
    runs.splice(i, 1);
    runs = joinRuns(runs);
  }
  if (runs.length < 2) return [{ ...whole, speaker: runs[0]?.speaker ?? whole.speaker }];
  // 先頭の一部は元の行の時刻のまま（行の鍵を変えない = 置き換えの操作が元の行を見つけ、話者の差し込みと同じ行を指す）
  return runs.map((r, i) => ({ startMs: i === 0 ? u.startMs : r.tokens[0].startMs, endMs: r.tokens.at(-1)!.endMs, text: r.tokens.map((t) => t.text).join("").trim(), speaker: r.speaker }));
}
