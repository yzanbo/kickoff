import type { ChatEvent } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";

export interface WorkingExecutionOptions {
  provider: ProviderId;
  model: string | null;
  effort: string | null;
  permission: string;
  fastRequested: boolean;
  /**
   * 推論の深さの出どころ（実際の値を知らせる AI で、この作業の記録 effort があるときだけ）。actual: 実際に動いている値 /
   * planned: 実際の値がまだ届いていない、送ったときの値（予定）。effortPlanned: actual のときの、その作業の予定
   */
  effortSource?: "actual" | "planned";
  effortPlanned?: string | null;
}

/**
 * この作業の開始通知と記録 effort だけを読む。前の作業の値を、起動待ちの間に今の値として見せない。
 * 推論の深さは、実際の値（メインの記録 effort）があればそれ、なければ作業の始めに残した予定、どちらもなければ開始通知・送った選択
 */
export function workingExecutionOf(chat: Chat, events: readonly ChatEvent[]): WorkingExecutionOptions {
  const started = chat.turn_started_at ? Date.parse(chat.turn_started_at) : NaN;
  const inTurn = (event: ChatEvent) => Number.isFinite(started) && Date.parse(event.created_at) >= started;
  let init: Extract<ChatEvent, { type: "init" }> | undefined;
  let actual: string | null = null;
  let planned: string | null | undefined;
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.type === "result" || event.type === "error") break;
    if (!inTurn(event)) continue;
    if (event.type === "init") init ??= event;
    // 予定はこの作業の始めに 1 つだけ（それより前はこの作業の記録ではない）
    if (event.type === "effort" && event.data.agent_id === undefined) {
      if (event.data.planned) {
        planned = event.data.level;
        break;
      }
      actual ??= event.data.level;
    }
  }
  const turnEffort = actual !== null ? { effort: actual, effortSource: "actual" as const, effortPlanned: planned ?? null } : planned != null ? { effort: planned, effortSource: "planned" as const } : null;
  return {
    provider: chat.provider,
    model: init?.data.model ?? chat.model,
    effort: init?.data.effort !== undefined ? init.data.effort : chat.effort,
    permission: init?.data.permission_mode ?? chat.permission_mode,
    // Fast は指定したかだけが分かり、実際に適用されたかは作業中には分からないことがある。
    fastRequested: chat.fast_mode,
    ...turnEffort,
  };
}
