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
    capturedToolState!.emitted.add("conv-1:call_dup");
    capturedToolState!.closed.add("conv-1:call_dup");
    capturedToolState!.emitted.add("conv-1:call_open");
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
