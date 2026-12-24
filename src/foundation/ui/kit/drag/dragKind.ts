import { useState, type DragEvent } from "react";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";

/**
 * いまドラッグしている物（ドラッグの間だけ。dragover ではデータを読めないので、始めたときに覚えて、落とす前に受けるかを決める）。
 * dragend・drop（落とした先の処理のあと）と、ウィンドウを離れたとき（Esc でやめて dragend が来ないことがある）に消す
 */
let current: { type: string; value: unknown } | undefined;
if (typeof window !== "undefined") {
  const clear = () => (current = undefined);
  window.addEventListener("dragend", clear, true);
  window.addEventListener("drop", () => setTimeout(clear), true);
  window.addEventListener("blur", clear);
}

/** ドラッグする物の種類（dataTransfer の種類と、中身の書き方・読み方） */
export interface DragKind<T> {
  type: string;
  /** ドラッグを始める（データを入れ、いまドラッグしている物として覚える。絵は呼ぶ側が startDragGhost で出す） */
  start(e: DragEvent, value: T): void;
  /** いまドラッグしている物（この種類でなければ undefined） */
  current(): T | undefined;
  /** ドラッグ中の物がこの種類か */
  isIn(e: DragEvent): boolean;
  /** 落とした物（この種類でない・読めなければ undefined） */
  read(e: DragEvent): T | undefined;
}

/** ドラッグする物の種類を作る（write で dataTransfer に書き、read で読み戻す。読めなければ undefined） */
export function dragKind<T>(type: string, codec: { write(value: T): string; read(raw: string): T | undefined }): DragKind<T> {
  return {
    type,
    start(e, value) {
      current = { type, value };
      e.dataTransfer.setData(type, codec.write(value));
      e.dataTransfer.effectAllowed = "move";
    },
    current: () => (current?.type === type ? (current.value as T) : undefined),
    isIn: (e) => e.dataTransfer.types.includes(type),
    read: (e) => {
      const raw = e.dataTransfer.getData(type);
      return raw === "" ? undefined : codec.read(raw);
    },
  };
}

/** 中身を JSON で書き、読むときは shape で形を確かめる（JSON でない・形が合わなければ undefined。ほかのウィンドウ・アプリから来た中身もある） */
export function jsonCodec<T>(shape: (value: unknown) => T | undefined): { write(value: T): string; read(raw: string): T | undefined } {
  return {
    write: (value) => JSON.stringify(value),
    read: (raw) => {
      try {
        return shape(JSON.parse(raw));
      } catch {
        return undefined;
      }
    },
  };
}

/** 運んでいるプロジェクトの中のパス（ノート・ファイルの行。選んだ行をつかめば選んだものすべて） */
export interface ProjectPaths {
  projectId: number;
  paths: readonly string[];
}

/** ドラッグの中身（JSON を読んだもの）をプロジェクトの中のパスとして読む（文字でないパスは外し、1 つも残らない・形が合わなければ undefined） */
export function projectPathsOf(value: unknown): ProjectPaths | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { projectId, paths } = value as Record<string, unknown>;
  if (typeof projectId !== "number" || !Array.isArray(paths)) return undefined;
  const strings = paths.filter((p): p is string => typeof p === "string");
  return strings.length > 0 ? { projectId, paths: strings } : undefined;
}

/**
 * ドラッグが終わったら onEnd を呼ぶ: 落とした（drop）・やめた（dragend）・ウィンドウを離れた（blur。Esc でやめて dragend が来ないことがある）。
 * 落とし先の枠（重ねている印）は、その落とし先が dragleave・drop を受けたときしか消えないと、中の物（行の並べ替えなど）が stopPropagation した・
 * 重ねたままやめたときに残るので、これで必ず消す。
 * 運んでいない間もいつも聞く: dragover のあとの描き直しは後回しにされるので、運んでいると描いてから聞き始めると、すぐに離したときの終わりを聞き逃して残る
 */
export function useDragEnd(onEnd: () => void) {
  useWindowEvent("dragend", onEnd, true, true);
  useWindowEvent("drop", onEnd, true, true);
  useWindowEvent("blur", onEnd);
}

/**
 * dragleave の行き先（relatedTarget）が、この文書の外か: ウィンドウの外（ない）か、中に埋め込んだ枠（iframe。HTML のノートなど）。
 * 枠に入ると、dragover も、枠の上からそのままウィンドウの外へ出た dragleave も、枠の中の文書だけに届く（Chromium の EventHandler::CancelDragAndDrop）。
 * 出たかをあとから知る方法がないので、枠に入ったところで離れたとみなす（枠から戻れば、また dragover が届く）
 */
export const leavesDocument = (to: EventTarget | null): boolean => to === null || (to as Partial<Element>).tagName === "IFRAME";

/** 運んでいる物が来た所（local = このウィンドウで始めた / otherWindow = ほかのウィンドウから運んできた。落とし先には、ほかのウィンドウの物を受けないものがある） */
export type DragFrom = "local" | "otherWindow";

/**
 * いま運んでいるこの種類の物が来た所（ドラッグの間だけ出す落とし先に使う。運んでいなければ null。ほかのウィンドウから運んできた物は、このウィンドウの上にある間だけ）
 */
export function useDragging(kind: DragKind<unknown>): DragFrom | null {
  const [from, setFrom] = useState<DragFrom | null>(null);
  // 始まりは dragstart でなく、重ねたときの dragover で見る: dragstart の中で描き直すと、ドラッグが取り消されることがある（dragGhost.ts の after と同じ）。
  // ほかのウィンドウから運んできた物は、dragstart がこのウィンドウに届かない。中の物が stopPropagation しても届くよう capture で受ける
  useWindowEvent("dragover", (e) => e.dataTransfer?.types.includes(kind.type) && setFrom(kind.current() === undefined ? "otherWindow" : "local"), from === null, true);
  // ほかのウィンドウから運んできた物は dragend も届かないので、この文書の外へ出たら消す（useDragEnd と同じく、いつも聞く）。
  // このウィンドウで始めた物は、外へ出しても続いているので残す
  useWindowEvent("dragleave", (e) => leavesDocument(e.relatedTarget) && kind.current() === undefined && setFrom(null), true, true);
  // 消すのは落とし先の処理のあと（drop は window の capture で先に受けるので、その場で消すと描き直しが先に済み、ドラッグの間だけ出す落とし先が
  // drop を受ける前に消えて、落としても何も起きない。上の current と同じ）
  useDragEnd(() => setTimeout(() => setFrom(null)));
  return from;
}
