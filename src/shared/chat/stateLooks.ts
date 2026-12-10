// チャットの状態の文と色の名前の表（画面とスマホが読む。純粋に保つ）
import { STATE_STRENGTH } from "@shared/chat/state";
import type { AgentState, BoardColumn } from "@shared/chat/types";

/**
 * 色の名前。画面の CSS は [data-state="<tone>"] が変数 --state-color を決める（styles/types/status-slot.css）。
 * スマホは同じ名前から色の値を引く
 */
export type StateTone = "needs-input" | "running" | "failed" | "unread" | "read" | "draft";

interface StateLook {
  label: string;
  tone: StateTone;
}

/** エージェントの状態の文と色 */
export const STATE_LOOKS = {
  needs_input: { label: "回答待ち", tone: "needs-input" },
  failed: { label: "失敗", tone: "failed" },
  unread: { label: "未読", tone: "unread" },
  running: { label: "作業中", tone: "running" },
  read: { label: "既読", tone: "read" },
} as const satisfies Record<AgentState, StateLook>;

/** カンバンの列の文と色（列は 5 つ。失敗は手当てするまで失敗の列） */
export const COLUMN_LOOKS = {
  running: { label: "作業中", tone: "running" },
  needs_input: { label: "回答待ち", tone: "needs-input" },
  unread: { label: "未読", tone: "unread" },
  read: { label: "既読", tone: "read" },
  failed: { label: "失敗", tone: "failed" },
} as const satisfies Record<BoardColumn, StateLook>;

/** 「下書き」（まだ送っていない。AI は何もしていない） */
export const DRAFT_LOOK = { label: "下書き", tone: "draft" } as const satisfies StateLook;

/**
 * いくつかの状態をまとめる: STATE_STRENGTH の順でいちばん強い状態を印に（空なら null）、状態ごとの数を添える
 */
export function summarizeStates(states: readonly AgentState[]): { mark: AgentState | null; counts: Record<AgentState, number> } {
  const counts: Record<AgentState, number> = { needs_input: 0, failed: 0, unread: 0, running: 0, read: 0 };
  for (const s of states) counts[s]++;
  return { mark: STATE_STRENGTH.find((s) => counts[s] > 0) ?? null, counts };
}

/** 状態ごとの数の文（「作業中 1・未読 2」。乗せた文・読み上げに使う）。states の順に並べ、数が 0 の状態は出さない */
export function stateCountsText(counts: Readonly<Record<AgentState, number>>, states: readonly AgentState[]): string {
  return states
    .filter((s) => counts[s] > 0)
    .map((s) => `${STATE_LOOKS[s].label} ${counts[s]}`)
    .join("・");
}
