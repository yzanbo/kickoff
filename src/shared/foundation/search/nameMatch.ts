// 名前で探すときの照合と点数（純粋）。⌘K の行の並べ方と AI の探すツールが同じこの関数を使う。
// 表記の揺れ（ひらがなとカタカナ・全角と半角・大文字と小文字）をそろえてから、打った言葉が名前にどう含まれるかで合い方を決める。
// 読みの辞書は持たない（漢字の名前を読みで当てるのは、読みを名前のほかの言い方として渡したときだけ）。
// 1 文字の打ち間違い（入れ替え・抜け・余分）は許さない（数の多いファイル・コミットで 1 文字違いの名前がたくさん当たり、並びが乱れるため）

/** 合い方（よく合う順）: 名前がぴったり・名前の頭から・言葉の頭から・途中・飛び飛び */
export const NAME_MATCH_KINDS = ["exact", "prefix", "wordPrefix", "substring", "subsequence"] as const;
export type NameMatchKind = (typeof NAME_MATCH_KINDS)[number];

/** 照合の相手 */
export interface NameMatchTarget {
  /** 名前と、そのほかの言い方（読み・英語・番号つきの名前・パスなど。どれも名前と同じ重さで見る） */
  names: readonly string[];
  /** 名前でない手がかり（プロジェクトの名前・フォルダなど。頭から・途中だけを見て、名前より低くする） */
  extras?: readonly string[];
}

/** 照合の結果 */
export interface NameMatch {
  kind: NameMatchKind;
  /** 合い方の点数（0〜100。大きいほどよく合う。ぴったりは 100。使い方の点数と足して並べる） */
  score: number;
}

/** 合い方ごとの点数の下限（同じ合い方の中では、名前に占める打った文字の割合が大きいほど上げる。幅は TIGHT_RANGE） */
const BASE: Record<Exclude<NameMatchKind, "exact" | "subsequence">, number> = { prefix: 80, wordPrefix: 60, substring: 40 };
const TIGHT_RANGE = 10;
/** 飛び飛びの点数（15〜35。途中で当たるものより必ず低い）: 当たった広がりの狭さ・言葉の頭で当たった割合・名前に占める打った文字の割合 */
const SUBSEQ_BASE = 15;
const SUBSEQ_COMPACT = 10;
const SUBSEQ_BOUNDARY = 6;
const SUBSEQ_TIGHT = 4;
/** 名前でない手がかりで当たったときの点数（言葉の頭から当たる名前より低い） */
const EXTRA_SCORE: Record<"prefix" | "wordPrefix" | "substring", number> = { prefix: 35, wordPrefix: 30, substring: 25 };
/** 飛び飛びの当たりを許す広がり（打った文字数の 3 倍 ＋ 3 まで。長いパスの中の離れた文字で当たらないように） */
const maxSpanOf = (length: number) => length * 3 + 3;
/** 飛び飛びで探すとき、1 文字目の位置を試す数の上限（長い名前で遅くならないように） */
const MAX_SUBSEQ_STARTS = 8;

/** 言葉の区切りになる文字（NFKC のあと。全角の記号は半角になっている） */
const SEPARATOR = /[\s/\\_\-.:,;()[\]{}<>「」『』【】・、。#@+&|'"`~!?=*]/;
const isLower = (c: string) => c >= "a" && c <= "z";
const isUpper = (c: string) => c >= "A" && c <= "Z";
const isDigit = (c: string) => c >= "0" && c <= "9";
const isAlpha = (c: string) => isLower(c) || isUpper(c);

/** カタカナ（ァ〜ヶ・ヽヾ）をひらがなにする差 */
const KANA_SHIFT = 0x60;
const foldKana = (code: number): number => ((code >= 0x30a1 && code <= 0x30f6) || code === 0x30fd || code === 0x30fe ? code - KANA_SHIFT : code);

/** 比べる形にした名前と、言葉の頭の位置（UTF-16 の位置。indexOf と同じ数え方） */
interface Folded {
  text: string;
  starts: ReadonlySet<number>;
}

/**
 * 比べる形にそろえる（NFKC で全角の英数と半角のカナをそろえ、小文字にし、カタカナをひらがなにする）。
 * 1 文字ずつ置き換えて長さを変えない（言葉の頭の位置を NFKC のあとの文字で決めるため。小文字で長さが変わる文字はそのまま）
 */
function fold(raw: string): Folded {
  const nfkc = raw.normalize("NFKC");
  const starts = new Set<number>();
  let text = "";
  for (let i = 0; i < nfkc.length; i++) {
    const c = nfkc[i];
    const prev = i > 0 ? nfkc[i - 1] : "";
    if (!SEPARATOR.test(c) && (i === 0 || SEPARATOR.test(prev) || (isLower(prev) && isUpper(c)) || (isAlpha(prev) && isDigit(c)) || (isDigit(prev) && isAlpha(c)))) starts.add(i);
    const lower = c.toLowerCase();
    const one = lower.length === 1 ? lower : c;
    text += String.fromCharCode(foldKana(one.charCodeAt(0)));
  }
  return { text, starts };
}

/** 比べる形の覚え（同じ名前を打つたびにそろえ直さない。多すぎたら捨てて作り直す） */
const foldedCache = new Map<string, Folded>();
const FOLDED_CACHE_LIMIT = 50_000;
function folded(raw: string): Folded {
  const hit = foldedCache.get(raw);
  if (hit) return hit;
  if (foldedCache.size >= FOLDED_CACHE_LIMIT) foldedCache.clear();
  const f = fold(raw);
  foldedCache.set(raw, f);
  return f;
}

/** 打った言葉を比べる形にして、空白で言葉に分ける（空なら空の配列） */
const queryWords = (query: string): string[] => fold(query).text.split(/\s+/).filter(Boolean);

/** 打った言葉を比べる形にそろえる（表記の揺れをそろえ、空白を 1 つに。打った言葉と選んだ行の組を覚えるときの鍵） */
export const foldQuery = (query: string): string => queryWords(query).join(" ");

/** 飛び飛びの当たり（なければ null）。1 文字目の位置を何か所か試し、いちばん狭く当たったものの点数 */
function subsequence(q: string, f: Folded): number | null {
  if (q.length < 2) return null;
  const t = f.text;
  const maxSpan = maxSpanOf(q.length);
  let best: number | null = null;
  let tries = 0;
  for (let s = t.indexOf(q[0]); s >= 0 && tries < MAX_SUBSEQ_STARTS; s = t.indexOf(q[0], s + 1), tries++) {
    let at = s;
    let boundaries = f.starts.has(s) ? 1 : 0;
    let ok = true;
    for (let k = 1; k < q.length; k++) {
      at = t.indexOf(q[k], at + 1);
      if (at < 0 || at - s >= maxSpan) {
        ok = false;
        break;
      }
      if (f.starts.has(at)) boundaries++;
    }
    if (!ok) continue;
    const span = at - s + 1;
    const score = SUBSEQ_BASE + SUBSEQ_COMPACT * (q.length / span) + SUBSEQ_BOUNDARY * (boundaries / q.length) + SUBSEQ_TIGHT * (q.length / t.length);
    if (best === null || score > best) best = score;
  }
  return best;
}

/** 名前 1 つとの合い方（なければ null。allowSubsequence が false なら飛び飛びは見ない） */
function matchOne(q: string, f: Folded, allowSubsequence: boolean): NameMatch | null {
  const t = f.text;
  if (t === q) return { kind: "exact", score: 100 };
  const tight = TIGHT_RANGE * (q.length / Math.max(t.length, 1));
  if (t.startsWith(q)) return { kind: "prefix", score: BASE.prefix + tight };
  const first = t.indexOf(q);
  if (first >= 0) {
    for (let at = first; at >= 0; at = t.indexOf(q, at + 1)) if (f.starts.has(at)) return { kind: "wordPrefix", score: BASE.wordPrefix + tight };
    return { kind: "substring", score: BASE.substring + tight };
  }
  if (!allowSubsequence) return null;
  const sub = subsequence(q, f);
  return sub === null ? null : { kind: "subsequence", score: sub };
}

/** 名前でない手がかり 1 つとの合い方（頭から・言葉の頭から・途中だけ。点数は EXTRA_SCORE） */
function matchExtra(q: string, f: Folded): NameMatch | null {
  const m = matchOne(q, f, false);
  if (!m) return null;
  const kind = m.kind === "exact" ? "prefix" : (m.kind as keyof typeof EXTRA_SCORE);
  return { kind, score: EXTRA_SCORE[kind] };
}

const better = (a: NameMatch | null, b: NameMatch | null): NameMatch | null => (!a ? b : !b ? a : b.score > a.score ? b : a);

/** 言葉 1 つと相手の、いちばんよい合い方 */
function matchWord(q: string, target: NameMatchTarget, allowSubsequence: boolean): NameMatch | null {
  let best: NameMatch | null = null;
  for (const name of target.names) best = better(best, matchOne(q, folded(name), allowSubsequence));
  if (best?.kind === "exact") return best;
  for (const extra of target.extras ?? []) best = better(best, matchExtra(q, folded(extra)));
  return best;
}

const rankOf = (kind: NameMatchKind) => NAME_MATCH_KINDS.indexOf(kind);

/** 言葉が 2 つ以上のときの合い方（matchName の説明のとおり。whole は言葉を空白 1 つでつないだもの） */
function matchWords(words: readonly string[], whole: string, target: NameMatchTarget): NameMatch | null {
  let wholeMatch: NameMatch | null = null;
  for (const name of target.names) wholeMatch = better(wholeMatch, matchOne(whole, folded(name), false));
  if (wholeMatch) return wholeMatch;
  let total = 0;
  let worst: NameMatchKind = "prefix";
  for (const w of words) {
    const m = matchWord(w, target, true);
    if (!m) return null;
    total += m.score;
    const kind = m.kind === "exact" ? "prefix" : m.kind;
    if (rankOf(kind) > rankOf(worst)) worst = kind;
  }
  return { kind: worst, score: total / words.length };
}

const NO_MATCH = (): null => null;

/**
 * 打った言葉 1 つで、たくさんの相手を照合する関数（打った言葉をそろえるのは作るときの 1 回だけ。数の多いファイルの名前などを打つたびに照合するため）。
 * 合い方は matchName と同じ
 */
export function nameMatcher(query: string): (target: NameMatchTarget) => NameMatch | null {
  const words = queryWords(query);
  if (words.length === 0) return NO_MATCH;
  if (words.length === 1) {
    const word = words[0];
    return (target) => matchWord(word, target, true);
  }
  const whole = words.join(" ");
  return (target) => matchWords(words, whole, target);
}

/**
 * 打った言葉と相手の合い方（当たらなければ null。空の言葉は当てない）。
 * 空白で区切った言葉が 2 つ以上なら、まず全体を名前の中のひと続きとして探し（「Docker の設定」）、なければ言葉ごとに名前か手がかりで当て、
 * どれも当たったときだけ当たりにする（点数は言葉ごとの平均・合い方はいちばん悪いもの。全体がぴったりでなければ「ぴったり」にしない）。
 * 同じ言葉でたくさんの相手を照合するときは nameMatcher
 */
export const matchName = (query: string, target: NameMatchTarget): NameMatch | null => nameMatcher(query)(target);
