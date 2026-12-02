// サブエージェントのカードの 2 行目（終わったもの）と、乗せたときに出す数（子チャットのカードと同じ並び: 状態で替わる 1 行と、乗せたときの細かい数）
import type { SubagentEntry } from "@shared/chat/subagents";
import { isOutputLimitError } from "@shared/chat/subagents";
import { formatTokens } from "@/foundation/ui/lib/format";
import { formatDuration } from "@/foundation/ui/lib/time";

/** 2 行目の種類（終わったサブエージェント）: 親への報告の書き出し / 止まった理由 */
export type SubagentLineKind = "report" | "reason";
export const SUBAGENT_LINE_LABELS: Record<SubagentLineKind, string> = { report: "報告", reason: "理由" };

/** 書き出しの長さの上限（1 行に切って出す。乗せたときに読める分だけ残す） */
const LINE_MAX = 400;

const excerpt = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX)}…` : line;
};

/**
 * 終わったサブエージェントのカードの 2 行目: 失敗・中断 = 止まった理由（通信の切断・出力の上限・知らせの文）/ 完了 = 親への報告の書き出し。
 * report は親への報告の本文（subagentReport）。出すものがなければ null
 */
export function subagentLineOf(entry: Pick<SubagentEntry, "status" | "network" | "outputLimit" | "summary">, report: string | undefined): { kind: SubagentLineKind; text: string } | null {
  if (entry.status === "failed" || entry.status === "stopped") {
    if (entry.network) return { kind: "reason", text: "通信が切れて止まりました" };
    if (entry.outputLimit || isOutputLimitError(entry.summary)) return { kind: "reason", text: "1 回の返答で書ける量の上限で止まりました" };
    return entry.summary?.trim() ? { kind: "reason", text: excerpt(entry.summary) } : null;
  }
  return report?.trim() ? { kind: "report", text: excerpt(report) } : null;
}

/** 乗せたときに出す数（ツールの回数・トークン数・かかった時間。分かるものだけ。1 行ずつ） */
export function subagentCounts(entry: Pick<SubagentEntry, "toolUses" | "tokens" | "durationMs">): string[] {
  return [
    entry.toolUses !== undefined ? `ツール ${entry.toolUses} 回` : null,
    entry.tokens !== undefined ? `${formatTokens(entry.tokens)} tokens` : null,
    entry.durationMs !== undefined ? `実行時間 ${formatDuration(entry.durationMs)}` : null,
  ].filter((line): line is string => line !== null);
}
