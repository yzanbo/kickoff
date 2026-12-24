import type { Chat } from "@shared/chat/types";
import type { DropSide } from "@/foundation/ui/lib/moveInList";
import type { DraggedDraft } from "./drag";
import type { DropLookup, DropVerdict } from "./dropPlan";

// 落とす操作の受け手の決め方（純粋。サイドバー・ボードで同じ）。落とし先の種類と判断の表は画面ごと（sidebar の sidebarDrops.ts・board の boardDrops.ts）、
// イベントを受けて印を付け、決めた落とし先の動きを呼ぶのは useDropReceiver

/** 落とし先の ID（行は行のキー、ほかは「落とし先の hook の useId:キー」。印のキーで、受け手の中で 1 つ） */
export type DropTargetId = string;

/**
 * 運んでいるもの（chats = チャット（選んでいた複数も。読み込んだ一覧で分かるもの）/ draft = 下書き）。local はこのウィンドウで始めたドラッグか
 * （ほかのウィンドウから運んだものは、dragover では中身が読めないので chats は空・draft は undefined。落としたときは読める）
 */
export type Dragged = { kind: "chats"; chats: readonly Chat[]; local: boolean } | { kind: "draft"; draft: DraggedDraft | undefined; local: boolean };

/** 判断に要る外の値（dropPlan の DropLookup に、ID からチャットを引くものを足したもの。画面では読み込んだ一覧から引く） */
export interface ReceiverLookup extends DropLookup<Chat> {
  chatOf: (id: number) => Chat | undefined;
}

/** 印の位置（行の前・後ろの線と、子にする枠） */
export type TargetAt = DropSide | "into";

/**
 * 落とし先の判断: dropPlan の DropVerdict に、外側の落とし先にも渡すか（ok の passOn）・印の位置（ok の at）と、行の並べ替えだけの unchanged
 * （受けて外へ渡さないが、落としても並びが変わらないので線を出さず、落としても何もしない）を足したもの。blocked の reason が null なら理由を出さない
 */
export type TargetVerdict<P = unknown> =
  | { kind: "pass" }
  | { kind: "ignore" }
  | { kind: "blocked"; reason: string | null }
  | { kind: "ok"; plan: P; note: string | null; passOn: boolean; at?: TargetAt }
  | { kind: "unchanged" };

export const PASS = { kind: "pass" } as const;

/** dropPlan の判断を、落とし先の判断にする（passOn は ok のとき外側へも渡すか） */
export function targetVerdict<P>(v: DropVerdict<P>, passOn = false): TargetVerdict<P> {
  return v.kind === "ok" ? { ...v, passOn } : v;
}

/** 判断の関数に渡す落とし先（context はその落とし先の判断に要る値、half はカーソルが落とし先の要素の上半分か下半分か） */
export interface TargetInput<C> {
  context: C;
  half: DropSide;
}

/**
 * 種類ごとの決まり（C = 判断に要る値・P = 落としたときの動きが受ける計画）。otherWindow が false なら、ほかのウィンドウから運んだものは外へ渡す。
 * 受けるなら、落とせなかったときのお知らせの見出し（refused）を書く（運んでいる間は中身を読めずに落とせる印を出すので、理由は落としたあとに出す）
 */
export interface TargetRule<C, P> {
  plan: (target: TargetInput<C>, dragged: Dragged, lookup: ReceiverLookup) => TargetVerdict<P>;
  otherWindow: false | { refused: string };
}

/** 画面ごとの種類の表の形（種類 → 判断に要る値と計画） */
export type DropTypes<T> = { [K in keyof T]: { context: unknown; plan: unknown } };

/**
 * 種類の表 T のうち、判断に要る値と計画が S と同じ種類の名前（画面をまたいで使う落とし先の hook が、その画面の表にある種類だけを受けるように。
 * 表にない種類を登録すると、受け手はその落とし先を黙って飛ばすため）
 */
export type KindsOf<T extends DropTypes<T>, S> = { [K in keyof T]: [T[K]] extends [S] ? ([S] extends [T[K]] ? K : never) : never }[keyof T] & string;

/** 画面ごとの判断の表（satisfies で書き、種類の表のすべての種類をそろえる。種類を足すと、判断を書くまで型の検査で落ちる） */
export type TargetRules<T extends DropTypes<T>> = { [K in keyof T]: TargetRule<T[K]["context"], T[K]["plan"]> };

/** 受け手が読む判断の表（種類の名前で引く。落とし先の値は登録した種類のものなので、受け手は中を見ない） */
export type ReceiverRules = Readonly<Record<string, TargetRule<never, unknown>>>;

/** 受け手が道筋で見つけた落とし先（内側から並べる） */
export interface DropTargetRef {
  id: DropTargetId;
  kind: string;
  context: unknown;
  half: DropSide;
}

/** 印（overMarks に入れる中身。dragover ごとに作り直すので、同じなら描き直さないよう文字 1 つ）: blocked = 落とせない（赤）/ ok = 落とせる / 位置 = 落とせて、そこに線・枠 */
export type TargetMark = "blocked" | "ok" | TargetAt;

/** 印の位置（行の線・枠。位置のない印・印がなければ null） */
export const markAt = (mark: TargetMark | undefined): TargetAt | null => (mark === "before" || mark === "after" || mark === "into" ? mark : null);

/** カーソルの横に出す文（error = 落とせない理由 / note = 除いたものの知らせ） */
export interface DropHint {
  text: string;
  tone: "error" | "note";
}

/**
 * 受け手の決めたこと: none = どれも受けない / taken = target が受ける（verdict はその判断。落としたときに動くのは target だけ）。
 * marks は印を付ける落とし先（ok と blocked だけ。決めた落とし先と、その判断が外へも渡すときに外側で受けた落とし先）、hint はカーソルの横の文
 * （外側のものを後に出す）、keeps は外へ渡さない判断で止まったか（受け手もイベントを外へ渡さない）
 */
export type DropDecision =
  | { kind: "none" }
  | {
      kind: "taken";
      target: DropTargetRef;
      verdict: Exclude<TargetVerdict, { kind: "pass" }>;
      marks: readonly { id: DropTargetId; mark: TargetMark }[];
      hint: DropHint | null;
      keeps: boolean;
    };

function markOf(v: TargetVerdict): TargetMark | null {
  if (v.kind === "blocked") return "blocked";
  return v.kind === "ok" ? (v.at ?? "ok") : null;
}

function hintOf(v: TargetVerdict): DropHint | null {
  if (v.kind === "blocked") return v.reason === null ? null : { text: v.reason, tone: "error" };
  return v.kind === "ok" && v.note !== null ? { text: v.note, tone: "note" } : null;
}

/**
 * 道筋の落とし先（内側から）のうち、どれが受けるか（dragover ごとに 1 回。落としたときは呼び直す）: 内側から判断の表に聞き、pass でない最初の落とし先に決める。
 * その判断が外へも渡す（ok の passOn）なら外側へも聞き、受けた落とし先にも印を付ける（ボードのタスクのレーンの中のグループの列は、列とレーンの両方）。
 * 表にない種類は見ない
 */
export function resolveDrop(path: readonly DropTargetRef[], dragged: Dragged, rules: ReceiverRules, lookup: ReceiverLookup): DropDecision {
  const table: Partial<ReceiverRules> = rules;
  let taken: { target: DropTargetRef; verdict: Exclude<TargetVerdict, { kind: "pass" }> } | undefined;
  const marks: { id: DropTargetId; mark: TargetMark }[] = [];
  let hint: DropHint | null = null;
  for (const target of path) {
    const rule = table[target.kind];
    if (!rule) continue;
    const verdict = dragged.local || rule.otherWindow ? rule.plan({ context: target.context as never, half: target.half }, dragged, lookup) : PASS;
    if (verdict.kind === "pass") continue;
    taken ??= { target, verdict };
    const mark = markOf(verdict);
    if (mark !== null) marks.push({ id: target.id, mark });
    hint = hintOf(verdict) ?? hint;
    if (verdict.kind !== "ok" || !verdict.passOn) return { kind: "taken", ...taken, marks, hint, keeps: true };
  }
  return taken ? { kind: "taken", ...taken, marks, hint, keeps: false } : { kind: "none" };
}

/**
 * dragover の扱い: accept = 落とせる（既定の動きを止め、カーソルを移す形に。並びの変わらない行も受ける）/ stop = 外へ渡さない
 * （どれも受けないときは何もしない。アプリの外側の既定の受け方に任せる）
 */
export function overHandling(d: DropDecision): { accept: boolean; stop: boolean } {
  if (d.kind === "none") return { accept: false, stop: false };
  return { accept: d.verdict.kind === "ok" || d.verdict.kind === "unchanged", stop: d.keeps };
}

/** 落としたイベントの扱い: 受けたら既定の動きを止め（prevent）、外へ渡さない判断なら外へ渡さない（stop） */
export function dropHandling(d: DropDecision): { prevent: boolean; stop: boolean } {
  return d.kind === "none" ? { prevent: false, stop: false } : { prevent: true, stop: d.keeps };
}

/**
 * このウィンドウで運んでいれば、カーソルの横に出ていた文（ほかのウィンドウから運んだものを落としたとき）。受けた落とし先と、その外側に聞く
 * （外側は、ほかのウィンドウからは受けない落とし先にも。グループの列の外側のタスクのレーンに落とせないものは、列の動きも除く）
 */
function unseenHint(path: readonly DropTargetRef[], d: DropDecision & { kind: "taken" }, dragged: Dragged, rules: ReceiverRules, lookup: ReceiverLookup): DropHint | null {
  const seen = resolveDrop(path.slice(path.indexOf(d.target)), { ...dragged, local: true }, rules, lookup);
  return (seen.kind === "taken" ? seen.hint : null) ?? hintOf(d.verdict);
}

/** 落としたときにすること（run = target の動きを呼ぶ / refuse = 落とせない理由をお知らせのダイアログで出す / none = 何もしない） */
export type DropOutcome =
  | { kind: "run"; target: DropTargetRef; plan: unknown; note: string | null; unseen: DropHint | null }
  | { kind: "refuse"; title: string; reason: string }
  | { kind: "none" };

/**
 * 落としたときにすること（d は落とした時点の resolveDrop）。動くのは決めた落とし先の ok だけ。落とせない理由と除いたものの知らせは、運んでいる間に
 * カーソルの横に出ている。ほかのウィンドウから運んだときだけは出ていないので、理由はここで出し、除いたものの知らせは unseen で動きに渡す
 */
export function dropOutcome(path: readonly DropTargetRef[], d: DropDecision, dragged: Dragged, rules: ReceiverRules, lookup: ReceiverLookup): DropOutcome {
  if (d.kind === "none") return { kind: "none" };
  const unseen = dragged.local ? null : unseenHint(path, d, dragged, rules, lookup);
  if (d.verdict.kind === "ok") return { kind: "run", target: d.target, plan: d.verdict.plan, note: d.verdict.note, unseen };
  const { otherWindow } = rules[d.target.kind];
  return d.verdict.kind === "blocked" && unseen && otherWindow ? { kind: "refuse", title: otherWindow.refused, reason: unseen.text } : { kind: "none" };
}
