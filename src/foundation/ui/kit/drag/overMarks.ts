import { useEffect, useId, type DragEvent } from "react";
import { createCell, useCell } from "@/foundation/ui/store/cell";

/** 落とし先の印（owner は印を持つ部品・hook、key はその中の落とし先、detail は印の中身: 落とせない理由・入る位置など。落とし先が決める） */
export interface OverMark<K = unknown, D = unknown> {
  owner: string;
  key: K;
  detail: D;
}

/** いまの dragover（event。DOM のイベント）で受けた落とし先の印 */
export interface OverMarks {
  event: object | null;
  list: readonly OverMark[];
}

/**
 * dragover を受けたあとの印: 新しい dragover なら前の dragover の印を捨てて作り直し、同じ dragover なら足す（1 つの owner の印は 1 つ）。
 * mark が null なら印を付けずに、新しい dragover の始まりだけにする（受けて外へ渡さないが、印のない落とし先）
 */
export function withOverMark(cur: OverMarks, event: object, mark: OverMark | null): OverMarks {
  const list = cur.event === event ? cur.list : [];
  if (mark === null) return cur.event === event ? cur : { event, list };
  return { event, list: [...list.filter((m) => m.owner !== mark.owner), mark] };
}

/**
 * dragover を受けたあとの印を、owner の印を list に替えて作り直したもの（1 回の dragover で、内と外のいくつもの落とし先に印を付ける受け手）。
 * 新しい dragover なら前の dragover の印を捨てる（list が空なら、新しい dragover の始まりだけ）。同じ dragover で何も変わらなければ cur のまま
 */
export function withOverMarks(cur: OverMarks, event: object, owner: string, list: readonly { key: unknown; detail: unknown }[]): OverMarks {
  const same = cur.event === event;
  const rest = same ? cur.list.filter((m) => m.owner !== owner) : [];
  if (same && list.length === 0 && rest.length === cur.list.length) return cur;
  return { event, list: [...rest, ...list.map(({ key, detail }) => ({ owner, key, detail }))] };
}

/** owner の印を消したあと（key を渡すと、その落とし先の印のときだけ。消すものがなければ cur のまま） */
export function withoutOverMark(cur: OverMarks, owner: string, key?: unknown): OverMarks {
  const list = cur.list.filter((m) => m.owner !== owner || (key !== undefined && !Object.is(m.key, key)));
  return list.length === cur.list.length ? cur : { event: cur.event, list };
}

/**
 * いまの dragover で受けた落とし先の印（すべての落とし先で 1 つ）。内側の落とし先が受けて stopPropagation すると、外側の落とし先は dragover を受けず、
 * 前の dragover で付けた自分の印を消す時を知らない。印を落とし先ごとの state でなくここに持ち、いまの dragover で受けた落とし先にだけ付ける
 * （1 回の dragover で内と外の 2 つが受けたときは、どちらにも付く）
 */
const marks = createCell<OverMarks>({ event: null, list: [] });

/**
 * 入れる前の印（イベントが道筋の落とし先をすべて通ってから、マイクロタスクで 1 回だけ marks に入れる。内と外の 2 つが受ける dragover で、
 * 内だけが受けた途中の印を知らせて外の部品を描き直さないため。React は道筋の落とし先を 1 つの DOM のリスナーの中で呼ぶ）
 */
let pending: OverMarks | undefined;

const flush = () => {
  const next = pending;
  pending = undefined;
  if (next !== undefined) marks.set(next);
};

const update = (change: (cur: OverMarks) => OverMarks) => {
  if (pending === undefined) queueMicrotask(flush);
  pending = change(pending ?? marks.get());
};

// ドラッグが終わったら、すべての印を消す（落とした・やめた・ウィンドウを離れた（Esc でやめて dragend が来ないことがある）。中の落とし先が
// stopPropagation した・重ねたままやめたときも残さない。消す時は dragKind の current と同じ）
if (typeof window !== "undefined") {
  const clearAll = () => update((cur) => (cur.list.length === 0 ? cur : { event: null, list: [] }));
  window.addEventListener("dragend", clearAll, true);
  window.addEventListener("drop", clearAll, true);
  window.addEventListener("blur", clearAll);
}

/** 印が同じか（dragover ごとに印を作り直すので、中身で比べて描き直さない） */
const sameMark = (a: OverMark | undefined, b: OverMark | undefined) =>
  a === b || (a !== undefined && b !== undefined && Object.is(a.key, b.key) && Object.is(a.detail, b.detail));

/**
 * 落とし先の印を付ける（1 つの部品・hook に 1 つ。いくつもの落とし先を key で見分ける）。印を読まないので、印が替わっても描き直さない
 * （印は描く部品が useOverMarkAt(owner, key) で自分の分だけを読む。サイドバーの行のように、1 つの hook の落とし先が多いとき）。
 * dragover を受けて外へ渡さない落とし先は、印を付けないときも receive を呼ぶ（前の dragover の外側の印を消すため）。外へ出た・落としたときは clear。
 * 消えたときも消す
 */
export function useOverMarkWriter<K, D>() {
  const owner = useId();
  useEffect(() => () => update((cur) => withoutOverMark(cur, owner)), [owner]);
  return {
    owner,
    /** dragover を受けて、key の落とし先に印を付ける */
    put: (e: DragEvent, key: K, detail: D) => update((cur) => withOverMark(cur, e.nativeEvent, { owner, key, detail })),
    /** dragover を受けたが印を付けない（外へ渡さない落とし先。前の dragover の印は消える） */
    receive: (e: DragEvent) => update((cur) => withOverMark(cur, e.nativeEvent, null)),
    /** dragover を受けて、この owner の印をすべて list に替える（受け手が 1 回の dragover で決めた印。空なら印を付けない） */
    putAll: (e: DragEvent, list: readonly { key: K; detail: D }[]) => update((cur) => withOverMarks(cur, e.nativeEvent, owner, list)),
    clear: (key?: K) => update((cur) => withoutOverMark(cur, owner, key)),
  };
}

/** useOverMarkWriter に、いまの dragover でこの hook の落とし先のどれかが受けたときの印 mark を足したもの（印を hook の持ち主が描くとき） */
export function useOverMark<K, D>() {
  const writer = useOverMarkWriter<K, D>();
  const mark = useCell(marks, (m) => m.list.find((x) => x.owner === writer.owner), sameMark) as OverMark<K, D> | undefined;
  return { ...writer, mark };
}

/** 印の並びが同じか（中身で比べる） */
const sameMarks = (a: readonly OverMark[], b: readonly OverMark[]) => a === b || (a.length === b.length && a.every((m, i) => sameMark(m, b[i])));

/**
 * owner の印のうち、key が where に合うもの（1 つの hook がいくつもの落とし先を描き、その印を hook で読むとき。where は描くたびに作り直さない。
 * owner が undefined なら読まない）
 */
export function useOverMarksWhere<K, D>(owner: string | undefined, where: (key: unknown) => key is K): readonly OverMark<K, D>[] {
  return useCell(marks, (m) => m.list.filter((x) => x.owner === owner && where(x.key)), sameMarks) as readonly OverMark<K, D>[];
}

/** owner の key の落とし先の印の中身（いまの dragover で受けていなければ undefined。owner が undefined なら読まない） */
export function useOverMarkAt<D>(owner: string | undefined, key: unknown): D | undefined {
  return useCell(marks, (m) => m.list.find((x) => x.owner === owner && Object.is(x.key, key))?.detail as D | undefined);
}
