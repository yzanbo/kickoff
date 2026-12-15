// サブエージェントの推論の深さ（実際の値と、起動したエージェントの深さ）を一覧の行に足す（collectSubagents の仕上げ。Node 依存なし）
import { isSubagentTool } from "@shared/ai/claudeTools";
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { SubagentEntry } from "./subagents";

/**
 * 行に runEffort（そのサブエージェントで AI が知らせた実際の値。agent_id = 行の agentId のいちばん新しいもの）と、
 * parentEffort（起動したエージェントの深さ = Agent で深さを指定しなかったときの予定。Claude Code は起動したセッションの深さを受け継ぐ）を足す。
 * 起動したのがメインエージェントなら、起動したときのメインの実際の値（なければその作業の予定）、入れ子なら起動したサブエージェントの値。
 * 記録 effort がないチャット（実際の値を知らせない AI）では何も足さない
 */
export function withSubagentEfforts(entries: SubagentEntry[], events: readonly ChatEvent[]): SubagentEntry[] {
  if (!events.some((e) => e.type === "effort")) return entries;
  // 起動したときのメインの深さ: そのときの実際の値。まだなければ、その作業で次に届いた実際の値
  // （Agent の呼び出しのフックで届くので、記録では起動の呼び出しの直後になる）、それもなければその作業の予定
  const launched = new Map<string, { planned: string | null; actual: string | null }>();
  let turn: { planned: string | null; actual: string | null; waiting: string[] } | null = null;
  const agentActual = new Map<string, string>();
  for (const e of events) {
    if (e.type === "effort") {
      const level = typeof e.data.level === "string" && e.data.level.trim() !== "" ? e.data.level.trim() : null;
      if (e.data.agent_id !== undefined) {
        if (level !== null) agentActual.set(e.data.agent_id, level);
      } else if (e.data.planned) turn = { planned: level, actual: null, waiting: [] };
      else if (level !== null) {
        turn ??= { planned: null, actual: null, waiting: [] };
        turn.actual = level;
        for (const id of turn.waiting) launched.set(id, { planned: turn.planned, actual: level });
        turn.waiting = [];
      }
    } else if (e.type === "tool_use" && isSubagentTool(e.data.name) && turn) {
      launched.set(e.data.id, { planned: turn.planned, actual: turn.actual });
      if (turn.actual === null) turn.waiting.push(e.data.id);
    }
  }
  const byKey = new Map(entries.map((s) => [s.key, s]));
  const memo = new Map<string, string | undefined>();
  // 起動したエージェントの深さ（入れ子は祖先をたどる。行のキーで覚える）
  const parentOf = (entry: SubagentEntry): string | undefined => {
    if (memo.has(entry.key)) return memo.get(entry.key);
    memo.set(entry.key, undefined);
    const parent = entry.parentKey === undefined ? undefined : byKey.get(entry.parentKey);
    const main = launched.get(entry.key);
    const value = parent ? (runOf(parent) ?? parent.effort ?? parentOf(parent)) : (main?.actual ?? main?.planned ?? undefined);
    memo.set(entry.key, value);
    return value;
  };
  const runOf = (entry: SubagentEntry) => (entry.agentId === undefined ? undefined : agentActual.get(entry.agentId));
  return entries.map((s) => {
    const runEffort = runOf(s);
    const parentEffort = parentOf(s);
    return { ...s, ...(runEffort !== undefined ? { runEffort } : {}), ...(parentEffort !== undefined ? { parentEffort } : {}) };
  });
}
