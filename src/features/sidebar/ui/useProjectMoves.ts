import { useEffect } from "react";
import type { Project } from "@shared/projects/types";
import { useCommandHandler } from "@/foundation/ui/commands";
import { useWorkspaceSwipe } from "./useWorkspaceSwipe";
import { projectMoves } from "./commands";
import type { NavView } from "./navLayoutModel";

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
  // 縦並びでは、選んだプロジェクト（ショートカット・開いた画面）が見えるところまでスクロールする
  useEffect(() => {
    if (layout !== "stack" || !current) return;
    document.querySelector(`.workspace-stack [data-project-id="${current.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [layout, current]);

  // トラックパッドの 2 本指スワイプ・タッチのドラッグで隣のプロジェクトへ（縦スライドは縦方向で受け取る）
  const swipe = useWorkspaceSwipe({ index, count: ordered.length, current: current?.id, go, active: layout !== "stack", axis: layout === "rail" ? "y" : "x" });

  // ショートカット（コマンドの表は ./commands.ts）: ⌥⌘← / ⌥⌘→（縦スライドは ↑ / ↓ も）・⌃Tab / ⌃⇧Tab で前後、⌃1〜9 で n 番目
  useCommandHandler(projectMoves, (move) => {
    if ("at" in move) return go(move.at);
    if (move.vertical && layout !== "rail") return false;
    if (!move.wrap) return go(index + move.step);
    if (ordered.length > 1) go((index + move.step + ordered.length) % ordered.length);
  });
  return swipe;
}
