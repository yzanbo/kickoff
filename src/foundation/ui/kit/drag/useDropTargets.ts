import type { DragEvent } from "react";
import { showDropHint } from "@/foundation/ui/kit/DropHint";
import type { DragKind } from "./dragKind";
import { useOverMark } from "./overMarks";

/** 落とし先の決まり（useDropTargets。key は落とし先を見分けるもの） */
export interface DropRules<V, K> {
  /** 受ける物か（省くとすべて受ける） */
  accepts?: (value: V, key: K) => boolean;
  /** 受けないとき、外側の落とし先へ渡す物か（省くと外側へも渡さない） */
  passThrough?: (value: V, key: K) => boolean;
  /** 受ける物でも、いまは落とせない理由。あれば落とせなくし、落とし先を赤く、カーソルの横に理由を出す */
  blockedBy?: (value: V, key: K) => string | null;
  /** 落とせるときに、カーソルの横に添える知らせ（運んだものの一部を扱わない、など。なければ null） */
  noteBy?: (value: V, key: K) => string | null;
}

/**
 * kind の物を落とせる所（いくつもの落とし先を key で見分けて 1 つの hook で持つ）。over は、いま重ねている落とし先の key（落とせないときも）、
 * blockedAt(key) はその落とし先に落とせない理由。propsFor(key) を落とし先の要素に渡す（ほかの種類のドラッグは受けない）。
 * accepts を渡すと受ける物だけで over にし、受けない物は外側の落とし先へも渡さない。ただし passThrough が true の物は、受けずに外側へ渡す。
 * 受けるのはこのウィンドウで始めたドラッグだけ（ほかのウィンドウから運んだ物は、dragover では中身が読めないので外側へ渡す。落としたときも外側へ渡し、
 * 印の出ている外側の落とし先に任せる）。印（over）は、いまの dragover で受けたときだけ（useOverMark）
 */
export function useDropTargets<V, K>(kind: DragKind<V>, onDrop: (value: V, key: K) => void, { accepts, passThrough, blockedBy, noteBy }: DropRules<V, K> = {}) {
  // 印の中身は落とせない理由（null は落とせる）
  const { mark: over, put, receive, clear } = useOverMark<K, string | null>();
  const ok = (value: V, key: K) => accepts === undefined || accepts(value, key);
  return {
    over: over?.key,
    blockedAt: (key: K) => (over !== undefined && over.key === key ? over.detail : null),
    propsFor: (key: K) => ({
      onDragOver: (e: DragEvent) => {
        const value = kind.isIn(e) ? kind.current() : undefined;
        if (value === undefined) return;
        if (!ok(value, key) && passThrough?.(value, key)) return;
        e.stopPropagation();
        if (!ok(value, key)) return receive(e);
        const blocked = blockedBy?.(value, key) ?? null;
        put(e, key, blocked);
        // 落とせないときは既定の動き（落とせない）のまま、理由をカーソルの横に出す
        if (blocked) return showDropHint(blocked, e.clientX, e.clientY);
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        const note = noteBy?.(value, key);
        if (note) showDropHint(note, e.clientX, e.clientY, "note");
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) clear(key);
      },
      onDrop: (e: DragEvent) => {
        clear();
        // ほかのウィンドウから運んだ物（dragover で受けなかった物）は、外側の落とし先へ渡す
        const value = kind.isIn(e) && kind.current() !== undefined ? kind.read(e) : undefined;
        if (value === undefined) return;
        if (!ok(value, key) && passThrough?.(value, key)) return;
        e.stopPropagation();
        e.preventDefault();
        if (ok(value, key) && !blockedBy?.(value, key)) onDrop(value, key);
      },
    }),
  };
}

