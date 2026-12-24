import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import { providerCan } from "@shared/ai/providers";
import type { ModelOption } from "@shared/ai/types";
import { effectiveUltracode, ultracodeSupportOf } from "@shared/ai/ultracode";
import { mainTurnEffort } from "@shared/chat/turnEffort";
import type { Chat } from "@shared/chat/types";
import type { ProviderId } from "@shared/settings/types";

export interface WorkingExecutionOptions {
  provider: ProviderId;
  model: string | null;
  effort: string | null;
  permission: string;
  fastRequested: boolean;
  /** ultracode を渡しているか（対応していないモデルでは、オンのままでも渡さないので false） */
  ultracode: boolean;
  /**
   * 推論の深さの出どころ（実際の値を知らせる AI のときだけ）。actual: 実際に動いている値（effortPlanned はその作業の予定）/
   * pending: 実際の値がまだ届いていない（予定の値は出さず、届くまで深さを出さない）
   */
  effortSource?: "actual" | "pending";
  effortPlanned?: string | null;
}

/**
 * この作業の開始通知と記録 effort だけを読む。前の作業の値を、起動待ちの間に今の値として見せない。
 * 推論の深さは、実際の値を知らせる AI ならメインの記録 effort の実際の値だけ（届くまで出さない）、知らせない AI は開始通知・送った選択
 */
export function workingExecutionOf(chat: Chat, events: readonly ChatEvent[], models: readonly ModelOption[]): WorkingExecutionOptions {
  const turnEvents = currentTurnEvents(chat, events);
  const init = turnEvents.findLast((event): event is ChatEventOf<"init"> => event.type === "init");
  const turn = providerCan(chat.provider, "actual_effort") ? (mainTurnEffort(turnEvents) ?? { actual: null, planned: null }) : null;
  const turnEffort = !turn ? null : turn.actual !== null ? { effort: turn.actual, effortSource: "actual" as const, effortPlanned: turn.planned } : { effort: null, effortSource: "pending" as const };
  const model = init?.data.model ?? chat.model;
  return {
    provider: chat.provider,
    model,
    effort: init?.data.effort !== undefined ? init.data.effort : chat.effort,
    permission: init?.data.permission_mode ?? chat.permission_mode,
    // Fast は指定したかだけが分かり、実際に適用されたかは作業中には分からないことがある。
    fastRequested: chat.fast_mode,
    ultracode: effectiveUltracode(ultracodeSupportOf(chat.provider, models, model), chat.ultracode),
    ...turnEffort,
  };
}

/** この作業の記録（いちばん新しい作業の終わり・失敗より後ろで、作業を始めた時刻より後ろのもの。始めた時刻が分からなければ空） */
function currentTurnEvents(chat: Chat, events: readonly ChatEvent[]): readonly ChatEvent[] {
  const started = chat.turn_started_at ? Date.parse(chat.turn_started_at) : NaN;
  if (!Number.isFinite(started)) return [];
  const end = events.findLastIndex((event) => event.type === "result" || event.type === "error");
  return events.slice(end + 1).filter((event) => Date.parse(event.created_at) >= started);
}
