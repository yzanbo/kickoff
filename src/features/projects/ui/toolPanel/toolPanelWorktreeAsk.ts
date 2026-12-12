// ツールパネルを描かない別ウィンドウ（ノート・ターミナル・ブラウザ・サイドバーなど）の ⌘K が、そのプロジェクトのツールパネルが見ている作業場所を、
// ツールパネルを描くウィンドウに聞く（ツールパネルの作業場所はウィンドウごとにメモリにだけあり、ほかのウィンドウからは読めないため）
import { useEffect, useState } from "react";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import type { AppHost } from "@/foundation/ui/shell/points";
import { drawsToolPanel } from "./toolViewOpenRequests";
import { toolPanelWorktreeOf } from "./useToolPanelWorktree";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** ツールパネルを描くウィンドウに、そのプロジェクトのツールパネルの作業場所を聞く（asker は聞いたウィンドウと聞いた回） */
    toolPanelWorktreeAsk: { projectId: number; asker: string };
    /** 聞かれた作業場所（null は本体） */
    toolPanelWorktreeIs: { projectId: number; asker: string; worktree: string | null };
  }
}

/** 答えを待つ上限（ツールパネルを描くウィンドウが読み込み中などで答えなければ、本体） */
const ASK_WAIT_MS = 1000;

/** 聞いた回の番号（同じウィンドウで続けて聞いても、前の答えを取り違えない） */
let asks = 0;

/** 聞くたびに新しい印（このウィンドウと聞いた回） */
const nextAsker = () => `${thisWindowId()}:${++asks}`;

/**
 * そのプロジェクトのツールパネルが見ている作業場所を、ツールパネルを描くウィンドウに聞く（enabled の間だけ。プロジェクトが変わったら聞き直す）。
 * 届くまでは undefined、本体は null
 */
export function useAskedToolPanelWorktree(projectId: number | undefined, enabled: boolean): string | null | undefined {
  const [answer, setAnswer] = useState<{ projectId: number; worktree: string | null } | null>(null);
  useEffect(() => {
    if (!enabled || projectId === undefined) return undefined;
    const asker = nextAsker();
    let answered = false;
    const settle = (worktree: string | null) => {
      answered = true;
      setAnswer({ projectId, worktree });
    };
    const off = onWindowMessage("toolPanelWorktreeIs", (m) => {
      if (m.asker === asker && !answered) settle(m.worktree);
    });
    const timer = setTimeout(() => {
      if (!answered) settle(null);
    }, ASK_WAIT_MS);
    postWindowMessage("toolPanelWorktreeAsk", { projectId, asker });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [enabled, projectId]);
  return answer !== null && answer.projectId === projectId ? answer.worktree : undefined;
}

/** ツールパネルを描くウィンドウ（本体か、ツールパネルの別ウィンドウ）: 聞かれたら、このウィンドウのツールパネルの作業場所を答える */
export const toolPanelWorktreeAnswerHost: AppHost = {
  id: "projects.toolPanelWorktreeAnswer",
  windows: "both",
  useEffect: () =>
    useEffect(
      () =>
        onWindowMessage("toolPanelWorktreeAsk", ({ projectId, asker }) => {
          if (drawsToolPanel()) postWindowMessage("toolPanelWorktreeIs", { projectId, asker, worktree: toolPanelWorktreeOf(projectId) ?? null });
        }),
      [],
    ),
};
