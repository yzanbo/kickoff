// Codex のサブエージェント → Agent の行とその下の作業（subagents.ts）
import { test } from "vitest";
import assert from "node:assert/strict";
import type { AgentEvent, SubagentInfo } from "@shared/ai/turnEvents";
import { createCodexSubagents } from "./subagents";
import type { ThreadItem } from "./protocol";

function recorder() {
  const events: AgentEvent[] = [];
  const progress: SubagentInfo[] = [];
  const subagents = createCodexSubagents({ emit: (e) => events.push(e), subagentProgress: (info) => progress.push(info) });
  return { subagents, events, progress };
}

const activity = (id: string, kind: string, agentThreadId: string, agentPath = "/root/check") =>
  ({ type: "subAgentActivity", id, kind, agentThreadId, agentPath, model: "gpt-6.3-astra", reasoningEffort: "high" }) as ThreadItem;
const command = (id: string) => ({ type: "commandExecution", id, command: "ls", status: "completed", exitCode: 0, aggregatedOutput: "a.txt" }) as unknown as ThreadItem;
const message = (id: string, text: string) => ({ type: "agentMessage", id, text }) as ThreadItem;

test("起動: Agent の行・subagent の対応付け・深さ・動いている状態を出し、発言前からモデルと深さがカードに付く", () => {
  const { subagents, events, progress } = recorder();
  assert.equal(subagents.item(null, activity("act-1", "started", "child")), true);
  assert.deepEqual(events.slice(0, 3), [
    { type: "tool_use", id: "act-1", name: "Agent", input: { description: "check" } },
    { type: "subagent", task_id: "child", tool_use_id: "act-1", description: "check", status: "running", model: "gpt-6.3-astra" },
    { type: "effort", level: "high", agent_id: "child" },
  ]);
  assert.deepEqual(progress.at(-1), { task_id: "child", tool_use_id: "act-1", description: "check", status: "running", tool_uses: 0 });
  events.length = 0;
  subagents.notify("child", "item/started", { item: command("c1") });
  subagents.notify("child", "item/completed", { item: command("c1") });
  subagents.notify("child", "item/completed", { item: message("m1", "見つけた") });
  assert.deepEqual(events, [
    { type: "tool_use", id: "c1", name: "Bash", input: { command: "ls" }, parent: "act-1", model: "gpt-6.3-astra" },
    { type: "tool_result", tool_use_id: "c1", content: "a.txt", is_error: false, parent: "act-1" },
    { type: "text", text: "見つけた", parent: "act-1", model: "gpt-6.3-astra" },
  ]);
  assert.deepEqual(progress.at(-1), { task_id: "child", tool_use_id: "act-1", description: "check", status: "running", tool_uses: 1, last_tool: "Bash" });
  // 知らないスレッドの知らせは読み飛ばす
  assert.equal(subagents.notify("other", "item/completed", { item: message("m2", "x") }), false);
});

test("終わり: 最後の発言を結果に出し、2 度は閉じない。終わりを知らされないままメインの作業が終わったものは、止まったものにする", () => {
  const { subagents, events, progress } = recorder();
  subagents.item(null, activity("act-1", "started", "child"));
  subagents.notify("child", "item/completed", { item: message("m1", "済んだ") });
  events.length = 0;
  subagents.item(null, activity("act-2", "completed", "child"));
  subagents.end();
  assert.deepEqual(events, [{ type: "tool_result", tool_use_id: "act-1", content: "済んだ", is_error: false }]);
  assert.equal(progress.at(-1)?.status, "completed");
  assert.equal(progress.at(-1)?.summary, "済んだ");

  const stopped = recorder();
  stopped.subagents.item(null, activity("act-1", "started", "child"));
  stopped.subagents.end();
  assert.deepEqual(stopped.events.at(-1), { type: "tool_result", tool_use_id: "act-1", content: "止まりました", is_error: true });
  assert.equal(stopped.progress.at(-1)?.status, "stopped");
});

test("入れ子: サブエージェントが起動したものは、その Agent の行の下に出す。spawnAgent の呼び出しは任せた文ごと 1 行にし、ほかのやりとりは出さない", () => {
  const { subagents, events } = recorder();
  subagents.item(null, activity("act-1", "started", "child"));
  events.length = 0;
  subagents.notify("child", "item/completed", {
    item: { type: "collabAgentToolCall", id: "spawn-1", tool: "spawnAgent", status: "completed", senderThreadId: "child", receiverThreadIds: ["grandchild"], prompt: "調べて", model: null, reasoningEffort: null },
  });
  subagents.notify("child", "item/completed", {
    item: { type: "collabAgentToolCall", id: "wait-1", tool: "wait", status: "completed", senderThreadId: "child", receiverThreadIds: [], prompt: null, model: null, reasoningEffort: null },
  });
  assert.deepEqual(events, [
    { type: "tool_use", id: "spawn-1", name: "Agent", input: { description: "サブエージェント", prompt: "調べて" }, parent: "act-1" },
    { type: "subagent", task_id: "grandchild", tool_use_id: "spawn-1", description: "サブエージェント", status: "running" },
  ]);
  subagents.notify("grandchild", "item/completed", { item: message("m1", "孫の答え") });
  subagents.notify("child", "item/completed", { item: activity("act-g", "completed", "grandchild") });
  // 終わりを知らされないまま、メインの作業が終わったもの（app-server ごと止まる）は止まったものに
  subagents.end();
  assert.deepEqual(events.slice(2), [
    { type: "text", text: "孫の答え", parent: "spawn-1" },
    { type: "tool_result", tool_use_id: "spawn-1", content: "孫の答え", is_error: false, parent: "act-1" },
    { type: "tool_result", tool_use_id: "act-1", content: "止まりました", is_error: true },
  ]);
});

test("サブエージェントの深さが変わった知らせは、そのサブエージェントの実際の深さにする", () => {
  const { subagents, events } = recorder();
  subagents.item(null, activity("act-1", "started", "child"));
  events.length = 0;
  subagents.notify("child", "thread/settings/updated", { threadSettings: { effort: "ultra" } });
  assert.deepEqual(events, [{ type: "effort", level: "ultra", agent_id: "child" }]);
});

test("並行起動と補完: 異なるモデル・深さ・未取得の個体が混ざらず、2 度目の起動通知で後から届いた値だけを補う", () => {
  const { subagents, events } = recorder();
  subagents.item(null, { type: "subAgentActivity", id: "act-a", kind: "started", agentThreadId: "th-a", agentPath: "/root/alpha", model: "gpt-6.3-astra", reasoningEffort: "high" } as ThreadItem);
  subagents.item(null, { type: "subAgentActivity", id: "act-b", kind: "started", agentThreadId: "th-b", agentPath: "/root/beta", model: "gpt-6.3-mini", reasoningEffort: "low" } as ThreadItem);
  // spawnAgent で先にモデル・深さなしで起動し、後から subAgentActivity で値が届いた場合は補う
  subagents.item(null, { type: "collabAgentToolCall", id: "spawn-c", tool: "spawnAgent", status: "completed", senderThreadId: "main", receiverThreadIds: ["th-c"], prompt: "確認", model: null, reasoningEffort: null } as ThreadItem);
  subagents.item(null, { type: "subAgentActivity", id: "act-c", kind: "started", agentThreadId: "th-c", agentPath: "/root/gamma", model: "gpt-6.3-astra", reasoningEffort: "medium" } as ThreadItem);
  // どちらも null の個体は値を埋めない
  subagents.item(null, { type: "subAgentActivity", id: "act-d", kind: "started", agentThreadId: "th-d", agentPath: "/root/delta", model: null, reasoningEffort: null } as ThreadItem);

  assert.deepEqual(
    events.filter((e) => e.type === "subagent" || e.type === "effort"),
    [
      { type: "subagent", task_id: "th-a", tool_use_id: "act-a", description: "alpha", status: "running", model: "gpt-6.3-astra" },
      { type: "effort", level: "high", agent_id: "th-a" },
      { type: "subagent", task_id: "th-b", tool_use_id: "act-b", description: "beta", status: "running", model: "gpt-6.3-mini" },
      { type: "effort", level: "low", agent_id: "th-b" },
      { type: "subagent", task_id: "th-c", tool_use_id: "spawn-c", description: "サブエージェント", status: "running" },
      { type: "subagent", task_id: "th-c", tool_use_id: "spawn-c", description: "サブエージェント", status: "running", model: "gpt-6.3-astra" },
      { type: "effort", level: "medium", agent_id: "th-c" },
      { type: "subagent", task_id: "th-d", tool_use_id: "act-d", description: "delta", status: "running" },
    ],
  );
});

test("空白トリムと重複防止: 空白のみのモデル・深さは記録せず、thread/settings/updated の同値通知は重ねて出さない", () => {
  const { subagents, events } = recorder();
  subagents.item(null, { type: "subAgentActivity", id: "act-1", kind: "started", agentThreadId: "th-1", agentPath: "/root/trim", model: "   ", reasoningEffort: " \n " } as ThreadItem);
  subagents.item(null, { type: "subAgentActivity", id: "act-2", kind: "started", agentThreadId: "th-1", agentPath: "/root/trim", model: " gpt-6.3-astra ", reasoningEffort: " high " } as ThreadItem);
  // 同値（空白違いを含む）は無視し、別値への変更だけ出す
  subagents.notify("th-1", "thread/settings/updated", { threadSettings: { effort: "high" } });
  subagents.notify("th-1", "thread/settings/updated", { threadSettings: { effort: "  " } });
  subagents.notify("th-1", "thread/settings/updated", { threadSettings: { effort: " medium " } });
  subagents.notify("th-1", "thread/settings/updated", { threadSettings: { effort: "medium" } });
  assert.deepEqual(
    events.filter((e) => e.type === "subagent" || e.type === "effort"),
    [
      { type: "subagent", task_id: "th-1", tool_use_id: "act-1", description: "trim", status: "running" },
      { type: "subagent", task_id: "th-1", tool_use_id: "act-1", description: "trim", status: "running", model: "gpt-6.3-astra" },
      { type: "effort", level: "high", agent_id: "th-1" },
      { type: "effort", level: "medium", agent_id: "th-1" },
    ],
  );
});
