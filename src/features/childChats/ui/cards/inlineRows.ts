// 子チャットのカードの中で開く会話（読むだけ）の行の組み立て（純粋）。会話の流れそのものではなく、何を話していたかを確かめるための軽い写し:
// 自分の発言・メインエージェントの返答・ツールのまとまり（数と最後の 1 つ）・作業の終わり・お知らせ
import type { ChatEvent } from "@shared/chat/chatEvent";

export type InlineRow =
  | { kind: "user"; key: string; text: string }
  | { kind: "reply"; key: string; text: string }
  /** 続けて呼んだツール（count 回。last は最後の呼び出し） */
  | { kind: "tools"; key: string; count: number; last: { name: string; input: Record<string, unknown> } }
  | { kind: "end"; key: string; status: "completed" | "failed" | "cancelled" }
  | { kind: "note"; key: string; text: string; failed: boolean };

const inputOf = (input: unknown): Record<string, unknown> => (input && typeof input === "object" ? (input as Record<string, unknown>) : {});

/** 記録（古い順）を、読むだけの行にする。サブエージェントの中の記録・思考・ツールの結果・承認は出さない（細かく見るなら右の欄で開く） */
export function inlineRowsOf(events: readonly ChatEvent[]): InlineRow[] {
  const rows: InlineRow[] = [];
  for (const e of events) {
    if ("parent" in e.data && e.data.parent) continue;
    if (e.type === "user") rows.push({ kind: "user", key: `u${e.id}`, text: e.data.text });
    else if (e.type === "text") rows.push({ kind: "reply", key: `r${e.id}`, text: e.data.text });
    else if (e.type === "tool_use") {
      const last = rows.at(-1);
      const call = { name: e.data.name, input: inputOf(e.data.input) };
      if (last?.kind === "tools") rows[rows.length - 1] = { ...last, count: last.count + 1, last: call };
      else rows.push({ kind: "tools", key: `t${e.id}`, count: 1, last: call });
    } else if (e.type === "result") rows.push({ kind: "end", key: `e${e.id}`, status: e.data.status });
    else if (e.type === "notice" || e.type === "error") rows.push({ kind: "note", key: `n${e.id}`, text: e.data.message, failed: e.type === "error" });
  }
  return rows;
}
