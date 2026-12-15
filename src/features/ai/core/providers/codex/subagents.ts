import { toolUse } from "@shared/ai/claudeTools";
import type { AgentEvent } from "@shared/ai/turnEvents";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import { clipToolResult } from "@/features/ai/core/providers/shared/events";
import { commandOutputDelta, createItemState, itemCompleted, itemStarted, type ItemState } from "./items";
import type { ThreadItem } from "./protocol";

/**
 * Codex のサブエージェント（multi-agent）を、Claude Code の Agent の 1 行と、その下の作業にする（画面のサブエージェントの行・欄が Agent の形を前提にしているため）。
 * 起動は起動したスレッドの subAgentActivity（started）か collabAgentToolCall（spawnAgent）で知らされ、中の作業は同じ app-server から、
 * サブエージェントのスレッドの ID が付いた知らせで届く（codex 0.177.4 で確かめた）。結果は終わり（completed・interrupted）にサブエージェントの最後の発言で出す。
 * サブエージェントがさらに起動したものは、その下に出す。中の守り（フック）と承認は、メインと同じ app-server の決まりで当たる
 */

type Activity = Extract<ThreadItem, { type: "subAgentActivity" }>;
type CollabCall = Extract<ThreadItem, { type: "collabAgentToolCall" }>;

interface Agent {
  /** Agent の行の呼び出し ID */
  toolId: string;
  /** 起動したサブエージェントの Agent の行（メインが起動したなら undefined） */
  parent?: string;
  description: string;
  model: string | null;
  /** 最後に記録した推論の深さ（2 度目の補完や同値通知の重複を防ぐ） */
  lastEffort: string | null;
  /** 最後の発言（結果に出す） */
  lastText: string;
  toolUses: number;
  done: boolean;
  items: ItemState;
}

/** サブエージェントの名前（agentPath "/root/check" の最後。なければ「サブエージェント」） */
const nameOf = (agentPath: string) => agentPath.split("/").filter(Boolean).at(-1) ?? "サブエージェント";
const nonEmpty = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export function createCodexSubagents(cb: Pick<ProviderCallbacks, "emit" | "commandOutput" | "subagentProgress">) {
  /** サブエージェントのスレッドの ID → 行 */
  const agents = new Map<string, Agent>();

  // サブエージェントの中の記録は、Agent の行の下に出す（発言・考え・ツールだけ。圧縮などメインの様子は動かさない）
  const childCallbacks = (threadId: string, agent: Agent): Pick<ProviderCallbacks, "emit" | "commandOutput" | "compacting"> => ({
    emit: (e: AgentEvent) => {
      if (e.type === "text") agent.lastText = e.text;
      // 使ったツールの数と、直近のツールを、動いている間も知らせる（サブエージェントの一覧の途中経過）
      if (e.type === "tool_use") {
        agent.toolUses++;
        progress(threadId, agent, "running", e.name);
      }
      if (e.type === "text" || e.type === "thinking" || e.type === "tool_use")
        cb.emit({
          ...e,
          parent: agent.toolId,
          ...(agent.model ? { model: agent.model } : {}),
        });
      else if (e.type === "tool_result") cb.emit({ ...e, parent: agent.toolId });
    },
    commandOutput: cb.commandOutput,
  });

  const progress = (threadId: string, agent: Agent, status: "running" | "completed" | "stopped", lastTool?: string) =>
    cb.subagentProgress?.({
      task_id: threadId,
      tool_use_id: agent.toolId,
      description: agent.description,
      status,
      tool_uses: agent.toolUses,
      ...(lastTool ? { last_tool: lastTool } : {}),
      ...(status === "running" ? {} : { summary: agent.lastText }),
    });

  /** サブエージェントが起動した（同じスレッドを 2 度知らされたら行は 1 つだけ。後から届いたモデル・深さがあれば補う） */
  const start = (
    from: string | null,
    threadId: string,
    toolId: string,
    description: string,
    extra: {
      prompt?: string | null;
      model: string | null;
      effort: string | null;
    },
  ) => {
    const model = nonEmpty(extra.model);
    const effort = nonEmpty(extra.effort);
    const existing = agents.get(threadId);
    if (existing) {
      if (existing.done) return;
      if (!existing.model && model) {
        existing.model = model;
        cb.emit({
          type: "subagent",
          task_id: threadId,
          tool_use_id: existing.toolId,
          description: existing.description,
          status: "running",
          model,
        });
      }
      if (!existing.lastEffort && effort) {
        existing.lastEffort = effort;
        cb.emit({ type: "effort", level: effort, agent_id: threadId });
      }
      return;
    }
    const parent = from === null ? undefined : agents.get(from)?.toolId;
    const agent: Agent = {
      toolId,
      ...(parent ? { parent } : {}),
      description,
      model,
      lastEffort: effort,
      lastText: "",
      toolUses: 0,
      done: false,
      items: createItemState(),
    };
    agents.set(threadId, agent);
    cb.emit({
      type: "tool_use",
      id: toolId,
      ...toolUse.agent(description, extra.prompt ? { prompt: extra.prompt } : {}),
      ...(parent ? { parent } : {}),
    });
    // 子スレッド ID とカード（tool_use_id）・実行モデルを対応付けて残す（発言前からバッジに出て、開き直しても残る）
    cb.emit({
      type: "subagent",
      task_id: threadId,
      tool_use_id: toolId,
      description,
      status: "running",
      ...(model ? { model } : {}),
    });
    if (effort) cb.emit({ type: "effort", level: effort, agent_id: threadId });
    progress(threadId, agent, "running");
  };

  const finish = (threadId: string, stopped: boolean) => {
    const agent = agents.get(threadId);
    if (!agent || agent.done) return;
    agent.done = true;
    const content = clipToolResult(agent.lastText) || (stopped ? "止まりました" : "");
    cb.emit({
      type: "tool_result",
      tool_use_id: agent.toolId,
      content,
      is_error: stopped,
      ...(agent.parent ? { parent: agent.parent } : {}),
    });
    progress(threadId, agent, stopped ? "stopped" : "completed");
  };

  /**
   * 起動したスレッド（メインなら null、サブエージェントならそのスレッドの ID）の項目のうち、サブエージェントのものを受ける（受けたら true）。
   * 起動の知らせは、項目が終わったとき（item/completed）だけ見る
   */
  const item = (from: string | null, item: ThreadItem): boolean => {
    if (item.type === "subAgentActivity") {
      const a = item as Activity;
      if (a.kind === "started")
        start(from, a.agentThreadId, a.id, nameOf(a.agentPath), {
          model: a.model,
          effort: a.reasoningEffort,
        });
      else if (a.kind === "completed" || a.kind === "interrupted") finish(a.agentThreadId, a.kind === "interrupted");
      return true;
    }
    if (item.type === "collabAgentToolCall") {
      // 待つ・指示を足すなどのやりとりは出さない（Claude Code の Agent の形にはない）。起動だけ、任せた文ごと 1 行にする
      const c = item as CollabCall;
      const child = c.receiverThreadIds[0];
      if (c.tool === "spawnAgent" && c.status === "completed" && child)
        start(from, child, c.id, "サブエージェント", {
          prompt: c.prompt,
          model: c.model,
          effort: c.reasoningEffort,
        });
      return true;
    }
    return false;
  };

  return {
    item,
    /** サブエージェントのスレッドの知らせ（知らないスレッドなら false = 読み飛ばす） */
    notify(threadId: string, method: string, p: Record<string, unknown>): boolean {
      const agent = agents.get(threadId);
      if (!agent) return false;
      const ccb = childCallbacks(threadId, agent);
      if (method === "item/started") itemStarted(p.item as ThreadItem, ccb, agent.items);
      else if (method === "item/completed") {
        const done = p.item as ThreadItem;
        if (!item(threadId, done)) itemCompleted(done, ccb, agent.items);
      } else if (method === "item/commandExecution/outputDelta") commandOutputDelta(String(p.itemId), String(p.delta ?? ""), ccb, agent.items);
      else if (method === "thread/settings/updated") {
        const level = nonEmpty((p.threadSettings as { effort?: unknown } | undefined)?.effort);
        if (level && level !== agent.lastEffort) {
          agent.lastEffort = level;
          cb.emit({ type: "effort", level, agent_id: threadId });
        }
      }
      return true;
    },
    /**
     * メインの作業が終わった: まだ終わりを知らされていないサブエージェントを、止まったものとして閉じる
     * （作業の終わりに app-server ごと止めるので、メインが完了していても、待たずに終えたサブエージェントは途中で止まる）
     */
    end(): void {
      for (const threadId of agents.keys()) finish(threadId, true);
    },
  };
}
