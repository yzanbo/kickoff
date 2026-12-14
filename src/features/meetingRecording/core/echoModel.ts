// 二重の落とし方: スピーカーから鳴った相手の声がマイクにも入ると、同じ言葉がマイクの側とアプリの側の両方に起こされる。
// マイクの側の発言ごとに、前後 WINDOW_MS のアプリの側の文と 2 文字の組の重なりを見て、確かな二重（DROP 以上）だけを消す。
// 迷う所（AMBIGUOUS〜DROP）は残す（こちらの発言を消さない）。イヤホンかは見分けず、いつも当てる（二重がなければ何も消えない）。
// マイクで起こした文は崩れやすく（「お部屋が二つ」→「おへややふたぶん」）文では見分けられないので、音の大きさでも見る:
// スピーカーの声がマイクに入る量（響きの量）を区切りから見積もり、マイクの音のほとんどが響きで説明できる発言も消す
import type { Utterance } from "./transcriptModel";

/** 音の大きさを見る幅（ms） */
export const LEVEL_FRAME_MS = 20;
/** これより小さい音は数えない（dB） */
const LOUD_DB = -45;
/** 響きで説明できないとみなす、見積もりより大きい分（dB。部屋の響きと見積もりの揺れの分） */
const MARGIN_DB = 10;
/** マイクは遅れて届くので、アプリの側の今と少し前（0・100・200ms）のいちばん大きい音と比べる */
const LAG_FRAMES = [0, 5, 10];
/** 響きで説明できない音の割合がこれ未満なら、相手の声の写りとして消す（こちらが話した発言は 0.5 前後、写りは 0.05 以下だった） */
export const ACOUSTIC_DROP = 0.1;
/** 見分けに使う最低の音の数（これより少なければ音では決めない） */
const MIN_FRAMES = 25;

/** 区切りの左右の音の大きさ（LEVEL_FRAME_MS ごとの dB。originMs は先頭の時刻で、発言の時刻と同じ物差し） */
export interface EchoLevels {
  mic: readonly number[];
  app: readonly number[];
  originMs: number;
}

/** 響きの量（マイク − アプリの dB）: アプリの側が大きい（上位 3 割の）所の真ん中の値。こちらの話し声が混ざっても真ん中は動きにくい */
export function echoGain(levels: EchoLevels): number | null {
  const n = Math.min(levels.mic.length, levels.app.length);
  const app = levels.app.slice(0, n);
  const threshold = [...app].sort((a, b) => a - b)[Math.floor(n * 0.7)] ?? 0;
  const diffs: number[] = [];
  for (let i = 0; i < n; i++) if (app[i] >= threshold && app[i] > LOUD_DB) diffs.push(levels.mic[i] - app[i]);
  if (diffs.length < MIN_FRAMES) return null;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

/** 発言の間のマイクの音のうち、響きで説明できない音の割合（音で決められなければ null） */
export function unexplainedShare(levels: EchoLevels, gain: number, startMs: number, endMs: number): number | null {
  const from = Math.max(0, Math.floor((startMs - levels.originMs) / LEVEL_FRAME_MS));
  const to = Math.min(levels.mic.length, levels.app.length, Math.ceil((endMs - levels.originMs) / LEVEL_FRAME_MS));
  let loud = 0;
  let unexplained = 0;
  for (let i = from; i < to; i++) {
    if (levels.mic[i] <= LOUD_DB) continue;
    loud++;
    const echo = Math.max(...LAG_FRAMES.map((lag) => levels.app[Math.max(0, i - lag)])) + gain;
    if (levels.mic[i] > echo + MARGIN_DB) unexplained++;
  }
  return loud < MIN_FRAMES ? null : unexplained / loud;
}

/** アプリの側の文を集める、マイクの側の発言の前後の幅 */
const WINDOW_MS = 3000;
/** これ以上重なれば、相手の声の写りとして消す */
export const ECHO_DROP = 0.6;
/** これ以上 ECHO_DROP 未満は迷う（残す） */
export const ECHO_AMBIGUOUS = 0.3;

/** 比べる前にそろえる（全角・半角と大文字・小文字をそろえ、空白・句読点・記号を落とす） */
const normalize = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");

/** 2 文字の組（並びの重なりは数えず、組の有無だけを見る） */
export function bigrams(text: string): Set<string> {
  const chars = [...normalize(text)];
  const out = new Set<string>();
  for (let i = 0; i + 1 < chars.length; i++) out.add(chars[i] + chars[i + 1]);
  return out;
}

/** マイクの側の文の 2 文字の組のうち、アプリの側の文にもあるものの割合（マイクの側が 1 文字以下なら 0 = 見分けられないので残す） */
export function echoOverlap(mic: string, app: string): number {
  const a = bigrams(mic);
  if (a.size === 0) return 0;
  const b = bigrams(app);
  let shared = 0;
  for (const g of a) if (b.has(g)) shared++;
  return shared / a.size;
}

export interface EchoJudged {
  kept: Utterance[];
  /** 消した発言（その時間はマイクの側の話者分離からも外す: スピーカーの声を話者に数えないため） */
  dropped: Utterance[];
  /** 迷って残した発言 */
  ambiguous: Utterance[];
}

/**
 * マイクの側の発言から、アプリの側の写りを落とす（app は前の区切りの分も含めてよい。アプリの側の発言はそのまま）。
 * levels は区切りの音の大きさ（なければ文だけで見る）
 */
export function dropEchoes(mic: readonly Utterance[], app: readonly Utterance[], levels: EchoLevels | null = null): EchoJudged {
  const out: EchoJudged = { kept: [], dropped: [], ambiguous: [] };
  const gain = levels ? echoGain(levels) : null;
  for (const u of mic) {
    const near = app.filter((a) => a.endMs >= u.startMs - WINDOW_MS && a.startMs <= u.endMs + WINDOW_MS).map((a) => a.text);
    const score = near.length === 0 ? 0 : echoOverlap(u.text, near.join(""));
    const share = levels && gain !== null ? unexplainedShare(levels, gain, u.startMs, u.endMs) : null;
    if (score >= ECHO_DROP || (share !== null && share < ACOUSTIC_DROP)) out.dropped.push(u);
    else {
      out.kept.push(u);
      if (score >= ECHO_AMBIGUOUS) out.ambiguous.push(u);
    }
  }
  return out;
}
