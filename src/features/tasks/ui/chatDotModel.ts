// タスクの一覧の行の点: タスクにつながるチャット（直につないだ・子チャット・ファイルのチャット）の状態を集める。
// 点はいちばん強い状態（chat の summaryState）、乗せた文は状態ごとの数。アーカイブしたチャットは数えない
import { summarizeStates, STATE_LOOKS } from "@shared/chat/stateLooks";
import { inStateOrder } from "@shared/chat/stateOrder";
import type { AgentState, Chat } from "@shared/chat/types";

/** 乗せた文に並べる状態（全体の並び。数が 0 のものは出さない） */
const TIP_STATES = inStateOrder(["running", "needs_input", "unread", "read", "failed"]);

/** タスクの番号 → つながるチャットの状態（chats は同じプロジェクトのチャット。添えたタスクで分ける） */
export function taskChatStates(chats: readonly Chat[], stateOf: (chat: Chat) => AgentState): ReadonlyMap<number, AgentState[]> {
  const map = new Map<number, AgentState[]>();
  for (const chat of chats) {
    if (chat.archived_at || !chat.task) continue;
    const states = map.get(chat.task.number);
    if (states) states.push(stateOf(chat));
    else map.set(chat.task.number, [stateOf(chat)]);
  }
  return map;
}

/** 点に乗せたときの文（「チャット 3 件（作業中 1・未読 2）」） */
export function chatStatesTip(states: readonly AgentState[]): string {
  const { counts } = summarizeStates(states);
  const parts = TIP_STATES.filter((s) => counts[s] > 0).map((s) => `${STATE_LOOKS[s].label} ${counts[s]}`);
  return `チャット ${states.length} 件（${parts.join("・")}）`;
}
