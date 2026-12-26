import { useEffect } from "react";
import type { Project } from "@shared/projects/types";
import { useCommandHandler } from "@/foundation/ui/commands";
import { useWorkspaceSwipe } from "./useWorkspaceSwipe";
import { projectMoves } from "./commands";
import type { NavView } from "./navLayoutModel";

/** 閉じたグループが開ききるのを待つ時間。過ぎたら待つのをやめる（開かないまま残すと、あとで利用者が見出しを開いたときに一覧が動く） */
const OPENING_MS = 1000;

/**
 * 隣のプロジェクトへの切り替え（トラックパッドの 2 本指スワイプ・タッチのドラッグ・ショートカット）と、
 * 縦並びで選んだプロジェクトを見えるところまでスクロールすること。切り替えるのは go（位置で選ぶ）
 */
export function useProjectMoves({ layout, ordered, index, current, go }: {
  layout: NavView["layout"];
  ordered: readonly Project[];
  index: number;
  current: Project | undefined;
  go: (to: number) => void;
}) {
  // 縦並びでは、選んだプロジェクト（ショートカット・開いた画面）が見えるところまでスクロールする（同じプロジェクトの名前などが変わっただけでは動かさない）
  const currentId = current?.id;
  useEffect(() => {
    if (layout !== "stack" || currentId === undefined) return;
    const scroll = () => {
      const page = document.querySelector(`.workspace-stack [data-project-id="${currentId}"]`);
      page?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      return page !== null;
    };
    if (scroll()) return;
    // 閉じたグループの中（移ると同時に開く）: 中身はこのあと描かれ、開ききるまで高さが決まらないので、描いたあとと開ききったあとに合わせる
    const frame = requestAnimationFrame(scroll);
    const opened = () => {
      if (scroll()) stop();
    };
    const timer = setTimeout(() => stop(), OPENING_MS);
    const stop = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener("transitionend", opened);
    };
    window.addEventListener("transitionend", opened);
    return stop;
  }, [layout, currentId]);

  // トラックパッドの 2 本指スワイプ・タッチのドラッグで隣のプロジェクトへ（縦スライドは縦方向で受け取る）
  const swipe = useWorkspaceSwipe({ index, count: ordered.length, current: currentId, go, active: layout !== "stack", axis: layout === "rail" ? "y" : "x" });

  // ショートカット（コマンドの表は ./commands.ts）: ⌥⌘← / ⌥⌘→（縦スライドは ↑ / ↓ も）・⌃Tab / ⌃⇧Tab で前後、⌃1〜9 で n 番目
  useCommandHandler(projectMoves, (move) => {
    if ("at" in move) return go(move.at);
    if (move.vertical && layout !== "rail") return false;
    if (!move.wrap) return go(index + move.step);
    if (ordered.length > 1) go((index + move.step + ordered.length) % ordered.length);
  });
  return swipe;
}
