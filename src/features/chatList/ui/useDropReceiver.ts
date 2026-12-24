import { createContext, use, useId, type DragEvent, type RefCallback } from "react";
import { alert } from "@/foundation/ui/kit/ask";
import { showDropHint } from "@/foundation/ui/kit/DropHint";
import { useOverMarkAt, useOverMarksWhere, useOverMarkWriter } from "@/foundation/ui/kit/drag/overMarks";
import { sideByHalf } from "@/foundation/ui/kit/drag/useReorder";
import { knownChat } from "@/features/chat/ui";
import { CHAT_DRAG, DRAFT_DRAG, draggedChats } from "./drag";
import { chatDropLookup } from "./dropActions";
import {
  dropHandling,
  dropOutcome,
  overHandling,
  resolveDrop,
  type Dragged,
  type DropHint,
  type DropTargetId,
  type DropTargetRef,
  type DropTypes,
  type ReceiverLookup,
  type ReceiverRules,
  type TargetMark,
} from "./dropTargetModel";

// 落とす操作の受け手（画面に 1 つ。サイドバー・ボードの根）と、落とし先の登録。決め方は dropTargetModel.ts、判断の表は画面ごと

/**
 * 落としたときの動き（plan・note は決めた落とし先の判断、dragged は落とした時点で読んだ運んだもの）。unseen は、ほかのウィンドウから運んだので
 * 運んでいる間に出せなかった、カーソルの横の文（落とした先の動きが知らせる。このウィンドウで運んだ・出す文がなければない）
 */
export type TargetRun<P> = (plan: P, note: string | null, dragged: Dragged, unseen?: DropHint | null) => void;

interface Entry {
  id: DropTargetId;
  kind: string;
  context: unknown;
  run: TargetRun<never>;
}

/**
 * 描いた落とし先の要素 → その登録（要素の ref で置き、外れたら消す）。受け手はイベントの道筋の要素から引くので、登録の中身はいつもその要素を描いた
 * ときの値（要素に onDragOver を直に書いたときと同じ）。描き直さなかった要素の登録も残る
 */
const targets = new WeakMap<Element, Entry>();

const targetRef =
  (entry: Entry): RefCallback<Element> =>
  (el) => {
    if (!el) return;
    targets.set(el, entry);
    return () => {
      if (targets.get(el) === entry) targets.delete(el);
    };
  };

/** 受け手の印の owner（落とし先の部品が自分の印を読む。受け手の外では undefined で、印を読まない） */
export const DropReceiverScope = createContext<string | undefined>(undefined);

const lookup: ReceiverLookup = { ...chatDropLookup, chatOf: knownChat };

/** dragover のときの運んでいるもの（チャット・下書きでなければ undefined。ほかのウィンドウから運んでいる間は中身が読めない） */
function overDragged(e: DragEvent): Dragged | undefined {
  if (CHAT_DRAG.isIn(e)) {
    const ids = CHAT_DRAG.current();
    return { kind: "chats", chats: draggedChats(ids ?? []), local: ids !== undefined };
  }
  if (!DRAFT_DRAG.isIn(e)) return undefined;
  const draft = DRAFT_DRAG.current();
  return { kind: "draft", draft, local: draft !== undefined };
}

/** 落としたときの運んだもの（落としたら、ほかのウィンドウから運んだものも読める） */
function dropDragged(e: DragEvent): Dragged | undefined {
  if (CHAT_DRAG.isIn(e)) return { kind: "chats", chats: draggedChats(CHAT_DRAG.read(e) ?? []), local: CHAT_DRAG.current() !== undefined };
  if (!DRAFT_DRAG.isIn(e)) return undefined;
  return { kind: "draft", draft: DRAFT_DRAG.read(e), local: DRAFT_DRAG.current() !== undefined };
}

/** イベントの道筋の落とし先（内側から根まで。上半分か下半分かは落とし先の要素の位置で決める: 行は開いた子の行を含む行の要素） */
function pathOf(e: DragEvent): { ref: DropTargetRef; entry: Entry }[] {
  const path: { ref: DropTargetRef; entry: Entry }[] = [];
  const start = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement;
  for (let el = start ?? null; el; el = el.parentElement) {
    const entry = targets.get(el);
    if (entry) path.push({ ref: { id: entry.id, kind: entry.kind, context: entry.context, half: sideByHalf(e, el, "y") }, entry });
    if (el === e.currentTarget) break;
  }
  return path;
}

/**
 * 落とす操作の受け手（画面の根に rootProps を付け、中を DropReceiverScope の owner で包む）: チャット（このウィンドウとほかのウィンドウから）と
 * 下書きの dragover・drop を根で受け、道筋の落とし先から resolveDrop で決める（dragover ごとに 1 回。落としたときは呼び直す）。印は土台の overMarks に
 * 1 回の dragover で 1 回だけまとめて入れ、根を出たら消す（ドラッグの終わり・落とした・ウィンドウを離れたときは overMarks が消す）。
 * 落としたときに動くのは決めた落とし先だけ（すること・ほかのウィンドウから運んだときの知らせは dropOutcome）。プロジェクト・グループの並べ替え
 * （useReorder）は種類が違うので受けない
 */
export function useDropReceiver(rules: ReceiverRules) {
  const { owner, putAll, clear } = useOverMarkWriter<DropTargetId, TargetMark>();
  return {
    owner,
    rootProps: {
      onDragOver: (e: DragEvent) => {
        const dragged = overDragged(e);
        if (!dragged) return;
        const d = resolveDrop(
          pathOf(e).map((p) => p.ref),
          dragged,
          rules,
          lookup,
        );
        putAll(e, d.kind === "taken" ? d.marks.map(({ id, mark }) => ({ key: id, detail: mark })) : []);
        const { accept, stop } = overHandling(d);
        if (stop) e.stopPropagation();
        if (d.kind === "taken" && d.hint) showDropHint(d.hint.text, e.clientX, e.clientY, d.hint.tone === "note" ? "note" : undefined);
        if (!accept) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) clear();
      },
      onDrop: (e: DragEvent) => {
        const dragged = dropDragged(e);
        if (!dragged) return;
        const path = pathOf(e);
        const refs = path.map((p) => p.ref);
        const d = resolveDrop(refs, dragged, rules, lookup);
        const { prevent, stop } = dropHandling(d);
        if (prevent) e.preventDefault();
        if (stop) e.stopPropagation();
        const next = dropOutcome(refs, d, dragged, rules, lookup);
        if (next.kind === "refuse") return void alert(next.title, next.reason);
        if (next.kind === "run") path.find((p) => p.ref.id === next.target.id)?.entry.run(next.plan as never, next.note, dragged, next.unseen);
      },
    },
  };
}

/**
 * 落とし先の hook が要素に付けるもの（T は画面の種類の表）: propsFor(種類, キー, 判断に要る値, 落としたときの動き) の ref を落とし先の要素に渡すと、
 * 描いた要素を受け手が見つける（落とし先はイベントを受けない）。ID はこの hook の useId とキー（行は id に行のキーを渡す）
 */
export function useTargetProps<T extends DropTypes<T>>() {
  const uid = useId();
  return {
    uid,
    // ID の既定値は本体で作る（引数の既定値にテンプレート文字列を書くと、React Compiler がこの hook を最適化できない）
    propsFor: <K extends keyof T & string>(kind: K, key: string | number, context: T[K]["context"], run: TargetRun<T[K]["plan"]>, id?: DropTargetId) => ({
      ref: targetRef({ id: id ?? `${uid}:${key}`, kind, context, run: run as TargetRun<never> }),
    }),
  };
}

/**
 * 落とし先の印を読む部品の受け手の owner（use(DropReceiverScope) の値）を確かめる。受け手の外（DropReceiverScope の上）で落とし先を作ると、
 * 受け手が決めても印が出ないまま黙って効かないので、開発中は投げ、製品では知らせを残して印を読まない
 */
function receiverOwner(owner: string | undefined): string | undefined {
  if (owner !== undefined) return owner;
  const message = "落とし先の印は、受け手（useDropReceiver）の DropReceiverScope の中の部品で読む";
  if (import.meta.env.DEV) throw new Error(message);
  console.error(`[drop] ${message}`);
  return undefined;
}

/** useTargetProps の落とし先の印（hook の持ち主が描くとき。キー → 印。いまの dragover で受けていなければ undefined） */
export function useTargetMarks(uid: string): (key: string | number) => TargetMark | undefined {
  const prefix = `${uid}:`;
  const marks = useOverMarksWhere<string, TargetMark>(receiverOwner(use(DropReceiverScope)), (key): key is string => typeof key === "string" && key.startsWith(prefix));
  return (key) => marks.find((m) => m.key === `${prefix}${key}`)?.detail;
}

/** 1 つの落とし先の印（行・枠の部品が自分の分だけ読む。印が動いても、印の変わった落とし先だけを描き直す）。id が undefined なら読まない（受け手の外でもよい） */
export function useTargetMark(id: DropTargetId | undefined): TargetMark | undefined {
  const owner = use(DropReceiverScope);
  return useOverMarkAt<TargetMark>(id === undefined ? owner : receiverOwner(owner), id);
}

/** 印の見た目のクラス（落とせないときは赤く。ok と位置は落とせる） */
export const targetMarkClass = (mark: TargetMark | undefined, look: { ok: string; blocked: string } = { ok: "drop-target", blocked: "drop-blocked" }): string | undefined =>
  mark === undefined ? undefined : mark === "blocked" ? look.blocked : look.ok;
