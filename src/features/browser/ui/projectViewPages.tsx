// browser がプロジェクトの画面の表（projectViews）に出す画面の中身
import { useEffect, useEffectEvent } from "react";
import { focusedTabOf, Panel, usePanel } from "@/features/panel/ui";
import { useShownHere } from "@/features/palette/ui";
import type { ProjectViewContext } from "@/features/projects/ui";
import { browserTabRecentRef } from "./browserPaletteModel";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** ツールパネルのブラウザのそのタブを前に出す（⌘K のブラウザのタブ。もう閉じていれば何もしない） */
    browserTab: { key: string };
  }
}

/**
 * ツールパネルのブラウザのタブ（欄 side。開いているかはツールパネルの殻と同じ店から読む）。ツールパネルの別ウィンドウも同じものを描く。
 * 欄ごと別ウィンドウへ移すボタンは置かない（タブは右クリック・ウィンドウの外へのドラッグで 1 つずつ別ウィンドウで開ける）。
 * frame: 横幅いっぱいの切り替え（メインのウィンドウだけ。別ウィンドウはウィンドウの大きさで決まるので渡さない）
 */
export function BrowserViewPage({ project, frame, request, takeRequest, visible = true }: ProjectViewContext) {
  // ブラウザだけの欄なので、新しいチャット・ターミナルの開く場所は渡さない
  const panel = usePanel("side", project.id);
  // 見ているタブ（⌘K の最近開いたものに、いま見ているものとして出さない）
  const shown = visible && panel.panelOpen ? focusedTabOf(panel) : undefined;
  useShownHere(shown ? browserTabRecentRef(project.id, shown.key) : null);
  // ⌘K で選んだタブを前に出す（ツールパネルを開いてブラウザにするのは頼んだ側の openToolView）
  const reveal = useEffectEvent((key: string) => {
    panel.showTab(key);
    takeRequest?.();
  });
  useEffect(() => {
    if (request?.kind === "browserTab") reveal(request.key);
  }, [request]);
  return <Panel panel={panel} frame={frame} />;
}
