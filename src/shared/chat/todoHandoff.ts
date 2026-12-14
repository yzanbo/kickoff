// AI を替えたときの引き継ぎの文に、替える前の AI の未完了 ToDo と持ち越しのできなかった ToDo を添える
import { TODO_STATUS_LABELS } from "@shared/ai/todoStatus";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import type { ChatEvent } from "./chatEvent";
import { collectTodoList, type TodoItem } from "./todoList";

const formatItem = (t: TodoItem): string =>
  `- [${TODO_STATUS_LABELS[t.status]}] ${t.content}${t.description ? `（${t.description}）` : ""}`;

/**
 * 区切りより前の記録全体と替える前の AI から、引き継ぎに添える ToDo の節を作る。
 * 未着手・作業中・できなかった と、持ち越したできなかった項目だけを載せる（完了・取りやめ・残っているもの・手で片付けたものは除く）。
 * 何もなければ null（通常の切り替えで引き継ぎ文を変えない）
 */
export function todoHandoffContext(events: readonly ChatEvent[], fromProvider: ProviderId): string | null {
  const list = collectTodoList(events);
  const active = list.items.filter((t) => t.status === "pending" || t.status === "in_progress" || t.status === "failed");
  const carried = list.carriedFailed;
  if (active.length === 0 && carried.length === 0) return null;
  const sections: string[] = [];
  if (active.length > 0) sections.push(`前の AI（${PROVIDER_LABELS[fromProvider]}）の未完了の ToDo:\n${active.map(formatItem).join("\n")}`);
  if (carried.length > 0) sections.push(`前の作業でできなかった ToDo:\n${carried.map(formatItem).join("\n")}`);
  return sections.join("\n\n");
}
