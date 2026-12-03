import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import { mainTurnEffort } from "@shared/chat/turnEffort";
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
  const turnEvents = currentTurnEvents(chat, events);
  const init = turnEvents.findLast((event): event is ChatEventOf<"init"> => event.type === "init");
  const turn = mainTurnEffort(turnEvents);
  const turnEffort = turn?.actual != null ? { effort: turn.actual, effortSource: "actual" as const, effortPlanned: turn.planned } : turn?.planned != null ? { effort: turn.planned, effortSource: "planned" as const } : null;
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

/** この作業の記録（いちばん新しい作業の終わり・失敗より後ろで、作業を始めた時刻より後ろのもの。始めた時刻が分からなければ空） */
function currentTurnEvents(chat: Chat, events: readonly ChatEvent[]): readonly ChatEvent[] {
  const started = chat.turn_started_at ? Date.parse(chat.turn_started_at) : NaN;
  if (!Number.isFinite(started)) return [];
  const end = events.findLastIndex((event) => event.type === "result" || event.type === "error");
  return events.slice(end + 1).filter((event) => Date.parse(event.created_at) >= started);
}
