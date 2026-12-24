// 失敗した作業の直す操作（続きから・深さを下げて・別のモデルで・巻き戻して再試行）の判定と、ワークフローの再開を頼む本文（純粋関数）
import type { ChatEvent } from "@shared/chat/chatEvent";
import { workflowResumeRequest } from "@shared/chat/prompts";
import { EFFORT_LEVELS, type ChatOptions, type EffortLevel } from "@shared/settings/types";
import { promptBefore, promptListOf } from "@/features/conversation/ui/promptList/promptHistory";
import type { FailedTurn } from "@/features/conversation/ui/rewindContext";

/**
 * いちばん新しい作業が、直す操作を出す失敗で終わっていればその作業（なければ undefined）。
 * 通信の切断（つながったら自動で再開する）・使用枠の上限（枠が戻ったら聞く）は、それぞれの仕組みに任せるので除く
 */
export function failedTurnOf(events: ChatEvent[]): FailedTurn | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === "user") return undefined;
    if (e.type !== "result") continue;
    // 通信の切断・使用枠の上限で止まったものは、それぞれの仕組み（つながったら再開・枠が戻ったら聞く）に任せる
    if (e.data.status !== "failed" || e.data.network || e.data.usage_limit) return undefined;
    const prompt = promptBefore(promptListOf(events), e.id);
    return { resultId: e.id, ...(prompt ? { prompt: { eventId: prompt.id, text: prompt.text } } : {}) };
  }
  return undefined;
}

/**
 * 1 段階下げた推論の深さ（そのモデルで選べるものの中で）。いまの深さが決まっていなければ既定の深さから、
 * 既定も分からなければ「中」にする。もう下げられなければ undefined
 */
export function lowerEffort(current: EffortLevel | null, fallback: EffortLevel | null | undefined, choices: readonly EffortLevel[]): EffortLevel | undefined {
  const base = current ?? fallback;
  const usable = EFFORT_LEVELS.filter((e) => choices.includes(e));
  if (!base) return usable.includes("medium") ? "medium" : usable[0];
  const index = usable.indexOf(base);
  return index > 0 ? usable[index - 1] : undefined;
}

/** 選んだワークフローの再開を頼む送信の本文。作業中なら待たせず、いまの作業に伝える（続きから始める ID などは、送る直前にコアが添える） */
export const workflowResumeBody = (runs: readonly { task_id: string; name: string }[], options: ChatOptions) => ({
  text: workflowResumeRequest(runs.map((run) => run.name)),
  options,
  attachments: [],
  when: "now" as const,
  resume_workflows: runs.map((run) => run.task_id),
});
