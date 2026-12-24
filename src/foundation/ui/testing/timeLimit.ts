// 時間を測るテストの上限を、いまのマシンの遅さに合わせて伸ばす（テストからだけ使う）。
// ほかのチャットの作業や同時に流れるほかのテストでマシンが混むと、入力の長さに比例する時間で終わる処理でも決め打ちの上限を超えて落ちるため。
// 時間のテストが見張るのは入力の長さに比例しない遅さ（長くすると 10 倍を超えて遅くなる）なので、混み具合の分だけ伸ばしても見逃さない。
import assert from "node:assert/strict";

/** 混んでいないマシン（Apple Silicon）で referenceWork にかかる時間（ms）。これより速いマシンでも上限は縮めない（遅さは 1 より小さくしない） */
const REFERENCE_MS = 9;

/**
 * 遅さを測る、決まった量の計算（文字列を作る・分ける・正規表現・並べ替え）。Kickoff のコードは使わない
 * （Kickoff のコードが遅くなったときに、上限まで伸びて遅さが隠れないように）
 */
function referenceWork(): number {
  let text = "";
  for (let i = 0; i < 40_000; i++) text += `<b a='${i}'>x${i % 7}</b>`;
  const parts = text.split("<");
  let matched = 0;
  for (const part of parts) if (/^b a='\d+'>x\d$/.test(part)) matched++;
  return matched + parts.map((part) => part.length).sort((a, b) => a - b).length;
}

/** 測った時間（ms）の中央値を、混んでいないときの時間で割った遅さ（1 以上。1 回だけ遅れても中央値は動かない） */
export function slowdownOf(samples: readonly number[], referenceMs: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)] ?? referenceMs;
  return Math.max(1, middle / referenceMs);
}

/** baseMs（混んでいないときの上限）を、いまの遅さの分だけ伸ばした上限（ms）。測る直前に呼ぶ（初めの 1 回は温めとして捨て、続く 3 回の中央値で遅さを決める） */
export function timeLimitMs(baseMs: number): number {
  referenceWork();
  const samples = Array.from({ length: 3 }, () => {
    const start = performance.now();
    referenceWork();
    return performance.now() - start;
  });
  return baseMs * slowdownOf(samples, REFERENCE_MS);
}

/** run にかかった時間（ms） */
export function timeOf(run: () => void): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

/** 上限を超えたときに、測り直す回数も入れた、測る回数 */
const TRIES = 3;

/**
 * measure（かかった時間（ms）を返す）が、いまの遅さの分だけ伸ばした上限（baseMs は混んでいないときの上限）より短いかを確かめる。
 * 遅さを測ったあとに急に混むこともあるので、超えたら上限から測り直し、どの回も超えたときだけ落とす（入力の長さに比例しない遅さなら、測り直しても超える）
 */
export function assertWithin(baseMs: number, label: string, measure: () => number, limitOf = timeLimitMs): void {
  const over: string[] = [];
  while (over.length < TRIES) {
    const maxMs = limitOf(baseMs);
    const took = measure();
    if (took < maxMs) return;
    over.push(`${took.toFixed(0)}ms（上限 ${maxMs.toFixed(0)}ms）`);
  }
  assert.fail(`${label}: ${over.join("・")}`);
}
