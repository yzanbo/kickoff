import "./streamReveal.css";
import type { Element, ElementContent, Root, RootContent } from "hast";

/**
 * 生成中の返答を、届いた塊のまま一度に出さず、少しずつ流れるように出すための純粋な部分。
 * - `nextRevealLength`: 次のフレームで何文字まで出すか（遅れが大きいほど速く追いつく）
 * - `revealLevels`: 出たばかりの文字を、出てからの時間で何段階かに分けた数（新しい順）
 * - `wrapStreamTail`: 描く木の終わりの文字を、その段階ごとに薄く出す span で包む（CSS の `.stream-fade-1` など）。ブロックへの割り振りは `splitTail`
 */

/** 遅れ（まだ出していない文字）を、おおよそこの時間で出し切る */
const CATCH_UP_MS = 320;
/** 遅れが少なくても、1 秒にこれだけは出す（最後の数文字がゆっくりになりすぎないように） */
const MIN_CHARS_PER_SECOND = 90;
/** 出たばかりの文字を薄く出す時間（この間に、段階ごとに濃くなる） */
export const REVEAL_FADE_MS = 300;
/** 薄く出す段階の数（新しいほど薄い。CSS の `.stream-fade-1` 〜 `.stream-fade-3`） */
const REVEAL_LEVELS = 3;

/** shown 文字まで出しているとき、dt ミリ秒後に何文字まで出すか（target を超えない。サロゲートペアの途中では切らない） */
export function nextRevealLength(text: string, shown: number, dtMs: number): number {
  const target = text.length;
  if (shown >= target) return target;
  const remaining = target - shown;
  const step = Math.max((MIN_CHARS_PER_SECOND * dtMs) / 1000, (remaining * Math.min(dtMs, CATCH_UP_MS)) / CATCH_UP_MS);
  let next = Math.min(target, shown + Math.max(1, Math.round(step)));
  // 絵文字などの 2 つで 1 文字のものは、片方だけを出さない
  const code = text.charCodeAt(next - 1);
  if (next < target && code >= 0xd800 && code <= 0xdbff) next += 1;
  return next;
}

/**
 * 少しずつ出すときに描く文の決まり（text の shown 文字目まで出したいとき、実際に出す長さ length と描く文 render）。
 * Markdown の書きかけの記号を補う・手前で止める決まりは `markdownReveal.ts` の `createMarkdownRevealLimit`
 */
export type RevealLimit = (text: string, shown: number) => { length: number; render: string };

/** 出した長さの記録（時刻と、その時に出していた文字数。古い順） */
export interface RevealMark {
  at: number;
  length: number;
}

/**
 * 出たばかりの文字を、出てからの時間で REVEAL_LEVELS 段階に分けた数（新しい順）。
 * marks は古い順の記録で、now - REVEAL_FADE_MS より古いものが 1 つ残っていれば、そこを境にする
 */
export function revealLevels(marks: readonly RevealMark[], now: number): number[] {
  const current = marks.at(-1)?.length ?? 0;
  const lengthAt = (time: number) => {
    // time の時点で出していた長さ（それより前の最後の記録。なければいちばん古い記録）
    let length = marks[0]?.length ?? current;
    for (const m of marks) {
      if (m.at > time) break;
      length = m.length;
    }
    return length;
  };
  const levels: number[] = [];
  let upper = current;
  for (let i = 1; i <= REVEAL_LEVELS; i++) {
    const lower = lengthAt(now - (REVEAL_FADE_MS * i) / REVEAL_LEVELS);
    levels.push(Math.max(0, upper - lower));
    upper = Math.min(upper, lower);
  }
  return levels;
}

/**
 * 出たばかりの文字の段階（新しい順の文字数）を、ブロックごとに割り振る（Markdown をブロックに分けて描くため）。
 * 後ろのブロックから、ブロックの文の長さ（記号を含む見積もり）まで割り当て、あふれた分を 1 つ前のブロックに渡す。
 * 段階の位置（何段階目か）は保つ。段階のないブロックは undefined（memo が効くように）
 */
export function splitTail(lengths: readonly number[], levels: readonly number[] | undefined): (number[] | undefined)[] {
  const out: (number[] | undefined)[] = lengths.map(() => undefined);
  if (!levels?.some((n) => n > 0)) return out;
  const left = levels.slice();
  for (let i = lengths.length - 1; i >= 0 && left.some((n) => n > 0); i--) {
    let room = lengths[i];
    const mine = left.map(() => 0);
    for (let b = 0; b < left.length && room > 0; b++) {
      const take = Math.min(left[b], room);
      mine[b] = take;
      left[b] -= take;
      room -= take;
    }
    if (mine.some((n) => n > 0)) out[i] = mine;
  }
  return out;
}

type Parent = Root | Element;

/**
 * 木の文字を後ろから数え、新しい段階から順に `span.stream-fade-<段階>` で包む（その場で書き換える）。
 * コードブロック（pre）の中は数えない（色付け・コピーが文字を読むため）。
 * 包んだ節は親ごとにまとめて、親の並びを 1 回だけ組み直す（節ごとに位置を探して差し替えると、文字の節の数の 2 乗かかるため）
 */
export function wrapStreamTail(tree: Root, levels: readonly number[]) {
  if (!levels.some((n) => n > 0)) return;
  // 文字の節を、親とともに前から集める
  const texts: { parent: Parent; node: { type: "text"; value: string } }[] = [];
  const walk = (parent: Parent) => {
    for (const child of parent.children as (RootContent | ElementContent)[]) {
      if (child.type === "text") texts.push({ parent, node: child });
      else if (child.type === "element" && child.tagName !== "pre") walk(child);
    }
  };
  walk(tree);
  // 後ろから、それぞれの文字が何段階目か（0 = 段階の外）を決める
  let level = 0;
  let left = levels[0] ?? 0;
  const nextLevel = () => {
    while (left <= 0 && level < levels.length) {
      level += 1;
      left = levels[level] ?? 0;
    }
  };
  nextLevel();
  // 親ごとの、差し替える節と包んだあとの並び
  const replaced = new Map<Parent, Map<object, ElementContent[]>>();
  for (let t = texts.length - 1; t >= 0 && level < levels.length; t--) {
    const { parent, node } = texts[t];
    const pieces: ElementContent[] = [];
    let end = node.value.length;
    while (end > 0 && level < levels.length) {
      const start = Math.max(0, end - left);
      pieces.push(fadeSpan(node.value.slice(start, end), level + 1));
      left -= end - start;
      end = start;
      nextLevel();
    }
    if (end > 0) pieces.push({ type: "text", value: node.value.slice(0, end) });
    pieces.reverse();
    let mine = replaced.get(parent);
    if (!mine) replaced.set(parent, (mine = new Map()));
    mine.set(node, pieces);
  }
  for (const [parent, mine] of replaced) {
    parent.children = (parent.children as ElementContent[]).flatMap((child) => mine.get(child) ?? [child]);
  }
}

function fadeSpan(value: string, level: number): Element {
  return { type: "element", tagName: "span", properties: { className: [`stream-fade-${level}`] }, children: [{ type: "text", value }] };
}
