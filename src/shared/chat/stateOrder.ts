// 状態を並べる順（Kickoff の全体で 1 つ。画面・メニューバー・スマホが同じ表を読む。純粋に保つ）
import type { AgentState } from "@shared/chat/types";

/**
 * 状態を並べる順: 下書き → 作業中 → 回答待ち → 未読 → 既読 → 失敗。
 * ボードの列・状態の数・要対応・メニューバー・子チャットの数・スマホの一覧は、ここから inStateOrder で引く（場所ごとに順を書かない）。
 * ボードの並び順「状態」は、順位 urgencyRank（@shared/chatList/urgency）で読む。
 * 失敗は手当てするまで残る（既読が並ばない所でもいちばん後ろ）。いくつかの状態を 1 つの印にまとめる強さ（state.ts の STATE_STRENGTH）は並びではないので別
 */
export const STATE_ORDER = ["draft", "running", "needs_input", "unread", "read", "failed"] as const satisfies readonly ("draft" | AgentState)[];

/** 並べる状態（下書きとエージェントの状態） */
export type OrderedState = (typeof STATE_ORDER)[number];

/** その場所で並べる状態を、全体の順（STATE_ORDER）にそろえる（その場所にない状態は飛ばす。渡した順は見ない） */
export function inStateOrder<const T extends OrderedState>(states: readonly T[]): readonly T[] {
  return STATE_ORDER.filter((state): state is T => (states as readonly OrderedState[]).includes(state));
}
