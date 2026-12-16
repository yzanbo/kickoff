// ACP 共通層のサブエージェント振り分け・拒否スコープ分離・unasked 整合・subagentTools 重複防止の検証
import assert from "node:assert/strict";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { fakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { acpParams, agyPermission, guardedRun, onPrompt, tick, update } from "@/features/ai/core/providers/testing/acp";
import type { AcpProviderSpec } from "./spec";
import type { AcpSubagentToolState } from "./delegation";
import { SKIPPED_AFTER_REJECT } from "./updates";
import { AcpProvider } from "./provider";

function foreignSpec(extra: Partial<AcpProviderSpec> = {}): AcpProviderSpec {
  return {
    id: "gemini",
    label: "TestACP",
    command: "test-acp",
    installHint: "",
    statusDetail: "",
    args: () => ["acp"],
    keys: { keyVars: [], apiKeyVar: null },
    authMethod: () => null,
    subagentOf: (call) => (call.name === "invoke_subagent" ? { description: "Sub", prompt: null, subagentType: null } : null),
    parseForeignToolCallId: (id) => {
      const i = id.indexOf(":");
      return i > 0 ? { sessionId: id.slice(0, i), innerId: id.slice(i + 1) } : null;
    },
    ...extra,
  };
}

test("ACP: 親の拒否と各サブエージェントの拒否はスコープ別に管理され、互いに SKIPPED_AFTER_REJECT へ波及しない", async () => {
  const agent = fakeAcpAgent({});
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-a", kind: "other", name: "invoke_subagent", status: "completed" });
    update(s, { sessionUpdate: "tool_call", toolCallId: "main-deny", kind: "execute", title: "rm -rf a", status: "pending", rawInput: { command: "rm -rf a" } });
    await agyPermission(s, { toolCallId: "main-deny", kind: "execute", title: "rm -rf a", rawInput: { command: "rm -rf a" } });
    // 親ツールを拒否したあと、サブエージェントのツールが通常の失敗をした場合は SKIPPED_AFTER_REJECT にしない
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "main-deny", status: "failed", rawOutput: "denied" });
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-a:t1", kind: "execute", title: "false", status: "pending", rawInput: { command: "false" } });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-a:t1", status: "failed" });
    // 同一サブエージェント内での拒否と並行ツール失敗には SKIPPED_AFTER_REJECT が付く
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-a:t2", kind: "execute", title: "echo x", status: "pending", rawInput: { command: "echo x" } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-a:t3", kind: "execute", title: "echo y", status: "pending", rawInput: { command: "echo y" } });
    await agyPermission(s, { toolCallId: "conv-a:t2", kind: "execute", title: "echo x", rawInput: { command: "echo x" } });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-a:t2", status: "failed", rawOutput: "user denied" });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-a:t3", status: "failed" });
    await tick();
  });

  const rec = recorder(() => ({ action: "deny", message: "" }));
  await guardedRun(new AcpProvider(foreignSpec(), { spawn: agent.spawn }), acpParams(), rec.cb, new AbortController().signal, { deleteGuard: true });

  const results = new Map(rec.events.filter((e) => e.type === "tool_result").map((e) => [e.tool_use_id, e.content]));
  assert.equal(results.get("conv-a:t1"), "失敗しました");
  assert.equal(results.get("conv-a:t2"), "user denied");
  assert.equal(results.get("conv-a:t3"), SKIPPED_AFTER_REJECT);
});

test("ACP: サブエージェントの承認付き execute は unasked で誤停止せず、無承認の execute 完了時は停止する", async () => {
  const exempt = tempDir();
  const approvedAgent = fakeAcpAgent({});
  onPrompt(approvedAgent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-1", kind: "other", name: "invoke_subagent", status: "completed" });
    const call = { toolCallId: "conv-1:call_ok", kind: "execute", title: "echo hi", rawInput: { CommandLine: "echo hi" } };
    update(s, { sessionUpdate: "tool_call", ...call, status: "pending" });
    await agyPermission(s, call);
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-1:call_ok", status: "completed", rawOutput: "hi" });
    await tick();
  });

  const okRec = recorder(() => ({ action: "allow" }));
  const okRes = await new AcpProvider(foreignSpec({ unaskedExemptDirs: () => [exempt] }), { spawn: approvedAgent.spawn }).run(
    acpParams({ sandbox: null }),
    okRec.cb,
    new AbortController().signal,
  );
  assert.equal(okRes.status, "completed");

  const unaskedAgent = fakeAcpAgent({});
  onPrompt(unaskedAgent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-1", kind: "other", name: "invoke_subagent", status: "completed" });
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-1:call_bad", kind: "execute", title: "rm -rf /tmp/x", status: "completed", rawInput: { CommandLine: "rm -rf /tmp/x" } });
    await tick();
  });
  const badRes = await new AcpProvider(foreignSpec({ unaskedExemptDirs: () => [exempt] }), { spawn: unaskedAgent.spawn }).run(
    acpParams({ sandbox: null }),
    recorder().cb,
    new AbortController().signal,
  );
  assert.equal(badRes.status, "failed");
  assert.match(badRes.error ?? "", /許可を聞かずに/);
});

test("ACP: subagentTools で既に発行・完了済みのツールは二重発行せず、tracker.isClosed 済み起動 ID は endSubagents で二重閉じしない", async () => {
  let capturedToolState: AcpSubagentToolState | null = null;
  let linkedCb: ((subSessionId: string, toolCallId: string) => void) | null = null;
  const closedIds = new Set<string>();

  const agent = fakeAcpAgent({});
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-done", kind: "other", name: "invoke_subagent", status: "completed" });
    linkedCb?.("conv-1", "sub-done");
    // 先にローカル側が conv-1:call_dup を発行＋完了し、かつ conv-1:call_open を発行済みとして記録する
    capturedToolState!.emitted.set("conv-1:call_dup", ["conv-1:call_dup"]);
    capturedToolState!.closed.add("conv-1:call_dup");
    capturedToolState!.emitted.set("conv-1:call_open", ["conv-1:call_open"]);
    // 後から ACP 側で同じ ID の通知が来ても二重の tool_use / tool_result を出さない
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-1:call_dup", kind: "execute", title: "ls", status: "completed", rawInput: { command: "ls" } });
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-1:call_open", kind: "execute", title: "pwd", status: "pending", rawInput: { command: "pwd" } });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-1:call_open", status: "completed", rawOutput: "/w" });
    // tracker 側でサブエージェント本体も完了済みとする
    closedIds.add("sub-done");
    await tick();
  });

  const rec = recorder();
  await new AcpProvider(
    foreignSpec({
      createSubagentTracker: (ctx) => {
        capturedToolState = ctx.toolState;
        linkedCb = ctx.onLinked;
        return {
          noteLaunch: () => {},
          resolveSession: () => null,
          isClosed: (id) => closedIds.has(id),
          stop: () => {},
        };
      },
    }),
    { spawn: agent.spawn },
  ).run(acpParams({ sandbox: null }), rec.cb, new AbortController().signal);

  // call_dup は tool_use も tool_result も出ていないこと
  assert.equal(rec.events.some((e) => e.type === "tool_use" && e.id === "conv-1:call_dup"), false);
  assert.equal(rec.events.some((e) => e.type === "tool_result" && e.tool_use_id === "conv-1:call_dup"), false);
  // call_open はローカル側が tool_use 発行済みのため tool_use はスキップし、未完了だった tool_result だけが出る
  assert.equal(rec.events.some((e) => e.type === "tool_use" && e.id === "conv-1:call_open"), false);
  assert.deepEqual(
    rec.events.filter((e) => e.type === "tool_result" && e.tool_use_id === "conv-1:call_open").map((e) => [e.content, e.parent]),
    [["/w", "sub-done"]],
  );
  // sub-done は tracker.isClosed === true なので endSubagents が空の tool_result を出さない
  assert.equal(rec.events.some((e) => e.type === "tool_result" && e.tool_use_id === "sub-done"), false);
});

test("ACP: singleUnboundSubagent は既紐づけ・既完了の単独カードへ未解決の孫・別個体ツールを誤配属せず emitted も汚染しない", async () => {
  let capturedToolState: AcpSubagentToolState | null = null;
  let linkedCb: ((subSessionId: string, toolCallId: string) => void) | null = null;
  const closedIds = new Set<string>();

  const agent = fakeAcpAgent({});
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-1", kind: "other", name: "invoke_subagent", status: "completed" });
    // conv-1 を sub-1 へ紐づけたあと、未リンクの孫 conv-gc のツールが届いても sub-1 へ誤配属されない
    linkedCb?.("conv-1", "sub-1");
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-gc:call_x", kind: "read", title: "File gc.txt", status: "completed", rawInput: { Path: "/w/gc.txt" } });
    await tick();
  });

  const rec = recorder();
  await new AcpProvider(
    foreignSpec({
      createSubagentTracker: (ctx) => {
        capturedToolState = ctx.toolState;
        linkedCb = ctx.onLinked;
        return { noteLaunch: () => {}, resolveSession: () => null, isClosed: (id) => closedIds.has(id), stop: () => {} };
      },
    }),
    { spawn: agent.spawn },
  ).run(acpParams({ sandbox: null }), rec.cb, new AbortController().signal);

  assert.equal(rec.events.some((e) => e.type === "tool_use" && e.id === "conv-gc:call_x"), false);
  assert.equal(capturedToolState!.emitted.has("conv-gc:call_x"), false);

  // 未紐づけでも既に tracker が完了済みとした単独起動へは誤配属しない
  const agentClosed = fakeAcpAgent({});
  let closedState: AcpSubagentToolState | null = null;
  onPrompt(agentClosed, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-done", kind: "other", name: "invoke_subagent", status: "completed" });
    closedIds.add("sub-done");
    update(s, { sessionUpdate: "tool_call", toolCallId: "conv-old:call_y", kind: "read", title: "File old.txt", status: "completed", rawInput: { Path: "/w/old.txt" } });
    await tick();
  });
  const recClosed = recorder();
  await new AcpProvider(
    foreignSpec({
      createSubagentTracker: (ctx) => {
        closedState = ctx.toolState;
        return { noteLaunch: () => {}, resolveSession: () => null, isClosed: (id) => closedIds.has(id), stop: () => {} };
      },
    }),
    { spawn: agentClosed.spawn },
  ).run(acpParams({ sandbox: null }), recClosed.cb, new AbortController().signal);

  assert.equal(recClosed.events.some((e) => e.type === "tool_use" && e.id === "conv-old:call_y"), false);
  assert.equal(closedState!.emitted.has("conv-old:call_y"), false);
});

test("ACP: 複数 diff 編集の発行済み実 ID 列（#0・#1）を subagentTools.emitted に保持し、ローカル先閉じ後の ACP 完了で二重発行しない", async () => {
  let capturedToolState: AcpSubagentToolState | null = null;
  let linkedCb: ((subSessionId: string, toolCallId: string) => void) | null = null;

  const agent = fakeAcpAgent({});
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-1", kind: "other", name: "invoke_subagent", status: "completed" });
    linkedCb?.("conv-1", "sub-1");
    update(s, {
      sessionUpdate: "tool_call",
      toolCallId: "conv-1:call_md",
      kind: "edit",
      title: "Edit multiple",
      status: "in_progress",
      content: [
        { type: "diff", path: "/w/a.ts", oldText: "a1", newText: "a2" },
        { type: "diff", path: "/w/b.ts", oldText: "b1", newText: "b2" },
      ],
    });
    // ローカル側が先に emitted.get を使って全 ID を閉じた想定
    const ids = capturedToolState!.emitted.get("conv-1:call_md") ?? [];
    capturedToolState!.closed.add("conv-1:call_md");
    assert.deepEqual([...ids], ["conv-1:call_md#0", "conv-1:call_md#1"]);
    // 後から ACP の completed が届いても二重閉じしない
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "conv-1:call_md", status: "completed", rawOutput: "done" });
    await tick();
  });

  const rec = recorder();
  await new AcpProvider(
    foreignSpec({
      createSubagentTracker: (ctx) => {
        capturedToolState = ctx.toolState;
        linkedCb = ctx.onLinked;
        return { noteLaunch: () => {}, resolveSession: () => null, stop: () => {} };
      },
    }),
    { spawn: agent.spawn },
  ).run(acpParams({ sandbox: null }), rec.cb, new AbortController().signal);

  assert.deepEqual(
    rec.events.filter((e) => e.type === "tool_use" && e.name !== "Agent").map((e) => e.id),
    ["conv-1:call_md#0", "conv-1:call_md#1"],
  );
  assert.equal(rec.events.some((e) => e.type === "tool_result" && String(e.tool_use_id).startsWith("conv-1:call_md")), false);
});
