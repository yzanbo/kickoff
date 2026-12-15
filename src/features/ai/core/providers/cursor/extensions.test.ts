// Cursor の ToDo の知らせ（cursor/update_todos）を偽の ACP のエージェントで確かめる（本物の agent・アカウントは使わない）
import assert from "node:assert/strict";
import { test } from "vitest";
import { acpParams as params, guardedRun, onPrompt, tick, update } from "@/features/ai/core/providers/testing/acp";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { fakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { cursorProvider } from "./provider";

test("Cursor の cursor/update_todos: 先着順に関わらずサブエージェント分は捨て、merge の status 省略を保つ", async () => {
  const agent = fakeAcpAgent({});
  onPrompt(agent, async (s) => {
    // 1) 別セッションの tool_call が先着し、あとから同じ toolCallId の通知が来た場合 → 捨てる
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-tc", kind: "other", title: "Update TODOs" }, "ses-sub");
    s.notify("cursor/update_todos", {
      toolCallId: "sub-tc",
      merge: false,
      todos: [{ id: "s1", content: "サブ先着", status: "pending" }],
    });
    // 2) 通知が先着し、あとから別セッションの tool_call が来た場合 → 捨てる
    s.notify("cursor/update_todos", {
      toolCallId: "sub-tc-early",
      merge: false,
      todos: [{ id: "s2", content: "サブ後着", status: "pending" }],
    });
    update(s, { sessionUpdate: "tool_call", toolCallId: "sub-tc-early", kind: "other", title: "Update TODOs" }, "ses-sub");
    // 3) tool_call が届かない不明な toolCallId も漏らさない
    s.notify("cursor/update_todos", {
      toolCallId: "orphan-tc",
      merge: false,
      todos: [{ id: "o1", content: "孤立", status: "pending" }],
    });
    // ACP 標準の plan（Plan モード用）は無視する
    update(s, { sessionUpdate: "plan", entries: [{ content: "計画", status: "pending" }] });
    // 4) 親: tool_call 先着 → cursor/update_todos 後着
    update(s, { sessionUpdate: "tool_call", toolCallId: "tc-1", kind: "other", title: "Update TODOs" });
    s.notify("cursor/update_todos", {
      toolCallId: "tc-1",
      merge: false,
      todos: [{ id: "1", content: "調べる", status: "in_progress" }, { id: "2", content: "直す", status: "pending" }],
    });
    // 5) 親: cursor/update_todos 先着 → tool_call 後着（merge: true で status 省略時は既存維持用に省略）
    s.notify("cursor/update_todos", {
      toolCallId: "tc-2",
      merge: true,
      todos: [{ id: "1", content: "詳しく調べる" }, { id: "2", content: "直す", status: "cancelled" }],
    });
    update(s, { sessionUpdate: "tool_call", toolCallId: "tc-2", kind: "other", title: "Update TODOs" });
    await tick();
  });
  const rec = recorder();
  await guardedRun(cursorProvider({ spawn: agent.spawn }), params(), rec.cb, new AbortController().signal);
  assert.deepEqual(rec.todos, [
    { session_id: "ses-1", merge: false, items: [{ id: "1", content: "調べる", status: "in_progress" }, { id: "2", content: "直す", status: "pending" }] },
    { session_id: "ses-1", merge: true, items: [{ id: "1", content: "詳しく調べる" }, { id: "2", content: "直す", status: "cancelled" }] },
  ]);
});

test("Cursor: session/load で会話を流し直している間に届いた cursor/update_todos は捨てる", async () => {
  const agent = fakeAcpAgent({ loadSession: true });
  agent.handle("session/load", async (p, s) => {
    s.notify("cursor/update_todos", {
      toolCallId: "tc-old",
      merge: false,
      todos: [{ id: "1", content: "古い ToDo", status: "pending" }],
    });
    await tick();
    return { sessionId: p.sessionId };
  });
  const rec = recorder();
  await guardedRun(cursorProvider({ spawn: agent.spawn }), params({ resumeSessionId: "old" }), rec.cb, new AbortController().signal);
  assert.deepEqual(rec.todos, []);
});
