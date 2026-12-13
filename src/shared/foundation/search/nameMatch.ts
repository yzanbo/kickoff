// 名前で探すときの照合と点数（純粋）。⌘K の行の並べ方と AI の探すツール・コミットの検索が同じこの関数を使う。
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
/** UTF-16 の 1 単位ごとの区切りか（0 はまだ調べていない・1 は区切りでない・2 は区切り。言葉の頭を見るたびに正規表現を通さない） */
const separatorTable = new Uint8Array(0x10000);
function isSeparator(code: number): boolean {
  let kind = separatorTable[code];
  if (kind === 0) separatorTable[code] = kind = SEPARATOR.test(String.fromCharCode(code)) ? 2 : 1;
  return kind === 2;
}
const isLower = (code: number) => code >= 0x61 && code <= 0x7a;
const isUpper = (code: number) => code >= 0x41 && code <= 0x5a;
const isDigit = (code: number) => code >= 0x30 && code <= 0x39;
const isAlpha = (code: number) => isLower(code) || isUpper(code);

/** カタカナ（ァ〜ヶ・ヽヾ）をひらがなにする差 */
const KANA_SHIFT = 0x60;
const foldKana = (code: number): number => ((code >= 0x30a1 && code <= 0x30f6) || code === 0x30fd || code === 0x30fe ? code - KANA_SHIFT : code);

/**
 * 比べる形にした名前。text はそろえた文で、nfkc（NFKC のあとの文字）と長さも位置も同じ。言葉の頭は nfkc の文字で決める
 * （小文字にする前の大文字で境目を見るため。位置ごとに覚えると、数の多いファイルの名前で作り置きが大きくなるので、要るときに見る）。
 * 外では foldForMatch で作って foldedMatcher に渡すだけにし、中は見ない
 */
export interface FoldedText {
  text: string;
  nfkc: string;
}

/** ASCII だけの文（NFKC で変わらず、1 文字ずつ小文字にしても文ごと小文字にしても同じになる） */
const ASCII_ONLY = /^[\u0000-\u007f]*$/;

/** UTF-16 の 1 単位ごとの比べる形（0 はまだ求めていない。文字の種類だけで決まり、大きさは決まっているので、名前の数によらない） */
const unitTable = new Uint16Array(0x10000);
/** 1 単位を小文字にしてカタカナをひらがなに（小文字で長さが変わる文字はそのまま。前後の文字は見ない） */
function foldUnit(code: number): number {
  const made = unitTable[code];
  if (made !== 0) return made;
  const c = String.fromCharCode(code);
  const lower = c.toLowerCase();
  const folded = foldKana((lower.length === 1 ? lower : c).charCodeAt(0));
  unitTable[code] = folded;
  return folded;
}
/** 一度に文字にする単位の数（String.fromCharCode に渡せる引数の数より十分小さく） */
const UNIT_CHUNK = 4096;

/** ASCII だけの文の比べる形（NFKC で変わらず、文ごと小文字にしても 1 単位ずつと同じ。パスなどの数の多い文で速い） */
const foldAscii = (raw: string): FoldedText => ({ text: raw.toLowerCase(), nfkc: raw });

/** ASCII でない文の比べる形（1 単位ずつ置き換え、まとめて文字にする。1 単位ずつつなぐより速い） */
function foldOther(raw: string): FoldedText {
  const nfkc = raw.normalize("NFKC");
  const units: number[] = new Array(nfkc.length);
  for (let i = 0; i < nfkc.length; i++) units[i] = foldUnit(nfkc.charCodeAt(i));
  let text = "";
  for (let at = 0; at < units.length; at += UNIT_CHUNK) text += String.fromCharCode.apply(null, units.length <= UNIT_CHUNK ? units : units.slice(at, at + UNIT_CHUNK));
  return { text, nfkc };
}

/**
 * 比べる形にそろえる（NFKC で全角の英数と半角のカナをそろえ、小文字にし、カタカナをひらがなにする）。
 * 1 単位ずつ置き換えて長さを変えない（言葉の頭の位置を NFKC のあとの文字で決めるため。小文字で長さが変わる文字はそのまま）
 */
const foldText = (raw: string): FoldedText => (ASCII_ONLY.test(raw) ? foldAscii(raw) : foldOther(raw));

/**
 * 相手の文を前もって比べる形にそろえる（foldedMatcher に渡す。そろえ方は nameMatcher と同じ）。数の多い相手（コミットの題と本文など）を
 * 打つたびに照合する呼び手が、そろえた形を持っておき、そろえ直さないため（持つ寿命は呼ぶ側が決める）
 */
export const foldForMatch = (raw: string): FoldedText => foldText(raw);

/** 言葉の頭か（UTF-16 の位置。indexOf と同じ数え方）: 区切りの次・小文字から大文字・英字と数字の境目。区切りそのものは頭でない */
function isWordStart(f: FoldedText, at: number): boolean {
  const c = f.nfkc.charCodeAt(at);
  if (isSeparator(c)) return false;
  if (at === 0) return true;
  const prev = f.nfkc.charCodeAt(at - 1);
  return isSeparator(prev) || (isLower(prev) && isUpper(c)) || (isAlpha(prev) && isDigit(c)) || (isDigit(prev) && isAlpha(c));
}

/** 作り置きに入れる文の長さの上限（名前・題は入り、本文は入らない。本文は数が多く 1 つが大きいので、覚えるとメモリを使いすぎる） */
const FOLD_CACHE_TEXT_MAX = 256;
/** 作り置きの数の上限（超えたら捨てて作り直す） */
const FOLD_CACHE_LIMIT = 50_000;

/**
 * 比べる形の作り置き（ASCII でない名前を、打つたびにそろえ直さない）。寿命は呼ぶ側が持つ（⌘K を開いている間など）。
 * 覚えた名前は、その元の文字列も掴んだままにする（split で切り出した名前なら元の出力全体）ので、モジュールの中にずっとは持たない
 */
export interface FoldCache {
  /** raw の比べる形（覚えていなければそろえて覚える。ASCII だけの文と長い文は覚えない） */
  readonly fold: (raw: string) => FoldedText;
}

export function createFoldCache(): FoldCache {
  const folded = new Map<string, FoldedText>();
  const fold = (raw: string): FoldedText => {
    // ASCII だけの文は、覚えた形を引くより作り直すほうが速い（2 万件のパスを覚えると、引くたびに表の中を飛び回って遅く、大きくもなる）
    if (ASCII_ONLY.test(raw)) return foldAscii(raw);
    if (raw.length > FOLD_CACHE_TEXT_MAX) return foldOther(raw);
    const hit = folded.get(raw);
    if (hit) return hit;
    if (folded.size >= FOLD_CACHE_LIMIT) folded.clear();
    const f = foldOther(raw);
    folded.set(raw, f);
    return f;
  };
  return { fold };
}

/** 打った言葉を比べる形にして、空白で言葉に分ける（空なら空の配列） */
const queryWords = (query: string): string[] => foldText(query).text.split(/\s+/).filter(Boolean);

/** 打った言葉を比べる形にそろえる（表記の揺れをそろえ、空白を 1 つに。打った言葉と選んだ行の組を覚えるときの鍵） */
export const foldQuery = (query: string): string => queryWords(query).join(" ");

/** 飛び飛びの当たり（なければ null）。1 文字目の位置を何か所か試し、いちばん狭く当たったものの点数 */
function subsequence(q: string, f: FoldedText): number | null {
  if (q.length < 2) return null;
  const t = f.text;
  const maxSpan = maxSpanOf(q.length);
  let best: number | null = null;
  let tries = 0;
  for (let s = t.indexOf(q[0]); s >= 0 && tries < MAX_SUBSEQ_STARTS; s = t.indexOf(q[0], s + 1), tries++) {
    let at = s;
    let boundaries = isWordStart(f, s) ? 1 : 0;
    let ok = true;
    for (let k = 1; k < q.length; k++) {
      at = t.indexOf(q[k], at + 1);
      if (at < 0 || at - s >= maxSpan) {
        ok = false;
        break;
      }
      if (isWordStart(f, at)) boundaries++;
    }
    if (!ok) continue;
    const span = at - s + 1;
    const score = SUBSEQ_BASE + SUBSEQ_COMPACT * (q.length / span) + SUBSEQ_BOUNDARY * (boundaries / q.length) + SUBSEQ_TIGHT * (q.length / t.length);
    if (best === null || score > best) best = score;
  }
  return best;
}

/** 名前 1 つとの合い方（なければ null。allowSubsequence が false なら飛び飛びは見ない） */
function matchOne(q: string, f: FoldedText, allowSubsequence: boolean): NameMatch | null {
  const t = f.text;
  if (t === q) return { kind: "exact", score: 100 };
  const tight = TIGHT_RANGE * (q.length / Math.max(t.length, 1));
  if (t.startsWith(q)) return { kind: "prefix", score: BASE.prefix + tight };
  const first = t.indexOf(q);
  if (first >= 0) {
    for (let at = first; at >= 0; at = t.indexOf(q, at + 1)) if (isWordStart(f, at)) return { kind: "wordPrefix", score: BASE.wordPrefix + tight };
    return { kind: "substring", score: BASE.substring + tight };
  }
  if (!allowSubsequence) return null;
  const sub = subsequence(q, f);
  return sub === null ? null : { kind: "subsequence", score: sub };
}

/** 名前でない手がかり 1 つとの合い方（頭から・言葉の頭から・途中だけ。点数は EXTRA_SCORE） */
function matchExtra(q: string, f: FoldedText): NameMatch | null {
  const m = matchOne(q, f, false);
  if (!m) return null;
  const kind = m.kind === "exact" ? "prefix" : (m.kind as keyof typeof EXTRA_SCORE);
  return { kind, score: EXTRA_SCORE[kind] };
}

const better = (a: NameMatch | null, b: NameMatch | null): NameMatch | null => (!a ? b : !b ? a : b.score > a.score ? b : a);

/** 照合の相手の形（S はそろえる前の文か、そろえた形。names・extras の意味は NameMatchTarget と同じ） */
interface TargetOf<S> {
  names: readonly S[];
  extras?: readonly S[];
}

/** 前もってそろえた照合の相手（foldForMatch で作った形。names・extras の意味は NameMatchTarget と同じ） */
export interface FoldedMatchTarget {
  names: readonly FoldedText[];
  extras?: readonly FoldedText[];
}

/** 言葉 1 つと相手の、いちばんよい合い方（名前がぴったりなら手がかりはそろえない） */
function matchWord<S>(q: string, target: TargetOf<S>, foldOf: (s: S) => FoldedText): NameMatch | null {
  let best: NameMatch | null = null;
  for (const name of target.names) best = better(best, matchOne(q, foldOf(name), true));
  if (best?.kind === "exact") return best;
  for (const extra of target.extras ?? []) best = better(best, matchExtra(q, foldOf(extra)));
  return best;
}

const rankOf = (kind: NameMatchKind) => NAME_MATCH_KINDS.indexOf(kind);

/**
 * 言葉が 2 つ以上のときの合い方（matchName の説明のとおり。whole は言葉を空白 1 つでつないだもの）。
 * 相手の文は 1 回だけそろえて言葉ごとに使い回す（作り置きに入らない長い本文を、言葉の数だけそろえ直さない）
 */
function matchWords<S>(words: readonly string[], whole: string, target: TargetOf<S>, foldOf: (s: S) => FoldedText): NameMatch | null {
  const names = target.names.map(foldOf);
  let wholeMatch: NameMatch | null = null;
  for (const f of names) wholeMatch = better(wholeMatch, matchOne(whole, f, false));
  if (wholeMatch) return wholeMatch;
  let extras: readonly FoldedText[] | null = null;
  let total = 0;
  let worst: NameMatchKind = "prefix";
  for (const w of words) {
    let m: NameMatch | null = null;
    for (const f of names) m = better(m, matchOne(w, f, true));
    if (m?.kind !== "exact") for (const f of (extras ??= (target.extras ?? []).map(foldOf))) m = better(m, matchExtra(w, f));
    if (!m) return null;
    total += m.score;
    const kind = m.kind === "exact" ? "prefix" : m.kind;
    if (rankOf(kind) > rankOf(worst)) worst = kind;
  }
  return { kind: worst, score: total / words.length };
}

const NO_MATCH = (): null => null;

/** 打った言葉 1 つで、foldOf でそろえた相手を照合する関数（nameMatcher と foldedMatcher の中身。違うのは相手のそろえ方だけ） */
function matcherOf<S>(query: string, foldOf: (s: S) => FoldedText): (target: TargetOf<S>) => NameMatch | null {
  const words = queryWords(query);
  if (words.length === 0) return NO_MATCH;
  if (words.length === 1) {
    const word = words[0];
    return (target) => matchWord(word, target, foldOf);
  }
  const whole = words.join(" ");
  return (target) => matchWords(words, whole, target, foldOf);
}

/**
 * 打った言葉 1 つで、たくさんの相手を照合する関数（打った言葉をそろえるのは作るときの 1 回だけ。数の多いファイルの名前などを打つたびに照合するため）。
 * 合い方は matchName と同じ。cache を渡せば相手の名前のそろえた形を覚え、次からそろえ直さない（寿命は FoldCache の説明）
 */
export function nameMatcher(query: string, cache?: FoldCache): (target: NameMatchTarget) => NameMatch | null {
  return matcherOf(query, cache ? cache.fold : foldText);
}

const asFolded = (f: FoldedText): FoldedText => f;

/** nameMatcher と同じ照合を、前もってそろえた相手（foldForMatch）にする関数（相手は打つたびにそろえ直さない） */
export function foldedMatcher(query: string): (target: FoldedMatchTarget) => NameMatch | null {
  return matcherOf(query, asFolded);
}

/**
 * 打った言葉と相手の合い方（当たらなければ null。空の言葉は当てない）。
 * 空白で区切った言葉が 2 つ以上なら、まず全体を名前の中のひと続きとして探し（「Docker の設定」）、なければ言葉ごとに名前か手がかりで当て、
 * どれも当たったときだけ当たりにする（点数は言葉ごとの平均・合い方はいちばん悪いもの。全体がぴったりでなければ「ぴったり」にしない）。
 * 同じ言葉でたくさんの相手を照合するときは nameMatcher
 */
export const matchName = (query: string, target: NameMatchTarget): NameMatch | null => nameMatcher(query)(target);
