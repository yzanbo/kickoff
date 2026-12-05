// 計画の承認のカードがない AI の、計画モードの作業の終わりの操作（計画の文書を開く・この計画で進める）の判定（純粋関数）
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { PermissionMode } from "@shared/settings/types";

/** 計画で進められる作業: いちばん新しい作業が最後まで終わり、その作業で計画を提示し（ExitPlanMode）、そのあと発言していないもの */
export interface PlanReady {
  resultId: number;
  /** 計画の文書の場所（記録に載っていなければ null） */
  planFile: string | null;
}

/** いちばん新しい作業が、計画で進められる終わり方をしていればその作業（なければ undefined） */
export function planReadyOf(events: ChatEvent[]): PlanReady | undefined {
  let resultId: number | null = null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === "user") return undefined;
    if (e.type === "result") {
      // 前の作業の終わりまで来たら、この作業では計画を提示していない
      if (resultId !== null || e.data.status !== "completed") return undefined;
      resultId = e.id;
      continue;
    }
    if (resultId === null || e.type !== "tool_use" || e.data.name !== "ExitPlanMode" || e.data.parent !== undefined) continue;
    const input = e.data.input as { planFilePath?: unknown } | null;
    return { resultId, planFile: typeof input?.planFilePath === "string" ? input.planFilePath : null };
  }
  return undefined;
}

/** 計画で進めるときに戻すモード（チャットの既定のモード。既定が計画のみなら毎回確認） */
export const modeAfterPlan = (defaultMode: PermissionMode): PermissionMode => (defaultMode === "plan" ? "default" : defaultMode);
