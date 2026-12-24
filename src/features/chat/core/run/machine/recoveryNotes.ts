// 止まったあとの再開の決まり（recovery.ts）が書く文: 聞くカード・お知らせに添えるもの
import type { RecoveryGate } from "./types";

/** 止まった理由（承認と同じ回答待ちの種類 ApprovalKind・ツール名にも、この名前を使う） */
export type RecoveryReason = RecoveryGate["reason"];

/** 理由ごとの、再開するかを聞くときの文（承認のカードと同じ回答待ち。Mac の通知も出る）と、再開の指示を送れなかったときのお知らせの頭 */
export const RECOVERY_RULES: Record<RecoveryReason, { ask(gate: RecoveryGate): { title: string; description: string; input: Record<string, unknown> }; resumeFailed: string }> = {
  reconnect: {
    ask: ({ attempts }) => ({
      title: "自動で再開できませんでした",
      description: `通信が切れて止まったため、自動で ${attempts} 回再開しましたが、続けられませんでした。つながっているか確かめてから再開してください。`,
      input: { attempts },
    }),
    resumeFailed: "自動で再開できませんでした",
  },
  usage_limit: {
    ask: ({ holds }) => ({ title: "使用枠が戻りました", description: `使用枠の上限で止まっていた作業を、続きから再開しますか？${holds ? "止めておいた送信待ちは、再開した作業が終わってから送ります。" : ""}`, input: {} }),
    resumeFailed: "再開できませんでした",
  },
};

/** 再開の指示を送れなかったときの、お知らせの頭 */
export const resumeFailedOf = (reason: RecoveryReason): string => RECOVERY_RULES[reason].resumeFailed;

const listOf = (what: string, names: readonly string[]): string => (names.length > 0 ? `${what} ${names.length} 件（${names.join("、")}）` : "");

/** お知らせに添える、止まったサブエージェントの文（「通信で止まったサブエージェント 2 件（調査、レビュー）」。なければ空） */
export const agentsNote = (gate: Pick<RecoveryGate, "agents">): string => listOf("通信で止まったサブエージェント", Object.values(gate.agents));

/** つながったら続きから再開を頼むものの文（サブエージェントとワークフロー。なければ空） */
export function resumedNote(gate: Pick<RecoveryGate, "agents" | "workflows">): string {
  const note = [agentsNote(gate), listOf("ワークフロー", gate.workflows)].filter(Boolean).join("と、");
  return note ? `${note}も、続きから再開するよう頼みます。` : "";
}

/** 枠が戻る時刻の表示（11/4 15:00） */
export function clockOf(iso: string): string {
  return new Date(iso).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
