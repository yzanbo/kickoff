// 記録 effort（@shared/ai/turnEvents）から、いまの作業の推論の深さ（実際に動いている値と、送ったときの予定）を読む。
// 子チャットのカード（コアの要約）・作業中の行・サブエージェントのバッジ・スマホが同じ読み方をする
import type { TurnEffort } from "@shared/ai/runSpec";
import type { ChatEvent } from "./chatEvent";

/**
 * メインエージェントの、いちばん新しい作業の深さ（予定の記録が作業の区切り。それより後ろの実際の値だけをその作業のものとする）。
 * 記録 effort が 1 つもなければ null（実際の値を知らせない AI・記録を残す前の作業）
 */
export function mainTurnEffort(events: readonly ChatEvent[]): TurnEffort | null {
  let actual: string | null = null;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type !== "effort" || e.data.agent_id !== undefined) continue;
    if (e.data.planned) return { actual, planned: e.data.level };
    actual ??= e.data.level;
  }
  return actual === null ? null : { actual, planned: null };
}
