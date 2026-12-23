import assert from "node:assert/strict";
import { test } from "vitest";
import type { SDKMessage } from "./wire";
import type { AgentEvent } from "@shared/ai/turnEvents";
import { createMessageState, emitSdkMessage } from "./messages";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";

/** 受け取ったイベントを記録する偽のコールバック */
function recorder() {
  const events: AgentEvent[] = [];
  const cb = { emit: (e: AgentEvent) => events.push(e), requestApproval: async () => ({ action: "deny" }) } as unknown as ProviderCallbacks;
  return { events, cb };
}

const stream = (event: object, parent: string | null = null) => ({ type: "stream_event", parent_tool_use_id: parent, event }) as unknown as SDKMessage;
const assistant = (content: object[], parent: string | null = null) =>
  ({ type: "assistant", parent_tool_use_id: parent, message: { content, usage: {} } }) as unknown as SDKMessage;

test("思考: 途中経過の始まりと終わりから時間を測り、中身が空でも時間つきで残す", () => {
  const { events, cb } = recorder();
  const timer = createMessageState();
  emitSdkMessage(stream({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }), cb, timer, 1_000);
  emitSdkMessage(stream({ type: "content_block_stop", index: 0 }), cb, timer, 9_500);
  emitSdkMessage(assistant([{ type: "thinking", thinking: "", signature: "s" }]), cb, timer, 9_600);
  assert.deepEqual(events, [{ type: "thinking", text: "", duration_ms: 8_500 }]);
});

test("思考: 終わりの知らせより先に中身が届いたら、始まりから数える。測れず中身も空なら残さない", () => {
  const { events, cb } = recorder();
  const timer = createMessageState();
  emitSdkMessage(stream({ type: "content_block_start", index: 1, content_block: { type: "redacted_thinking", data: "x" } }), cb, timer, 2_000);
  emitSdkMessage(assistant([{ type: "redacted_thinking", data: "x" }]), cb, timer, 5_000);
  emitSdkMessage(stream({ type: "content_block_stop", index: 1 }), cb, timer, 5_100);
  emitSdkMessage(assistant([{ type: "thinking", thinking: "  ", signature: "s" }]), cb, timer, 6_000);
  assert.deepEqual(events, [{ type: "thinking", text: "", duration_ms: 3_000 }]);
});

test("思考: サブエージェントの思考は測らず、中身があればどのサブエージェントのものかを付けて残す", () => {
  const { events, cb } = recorder();
  const timer = createMessageState();
  emitSdkMessage(stream({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }, "tu1"), cb, timer, 1_000);
  emitSdkMessage(assistant([{ type: "thinking", thinking: "考え", signature: "s" }], "tu1"), cb, timer, 2_000);
  emitSdkMessage(assistant([{ type: "thinking", thinking: "", signature: "s" }], "tu1"), cb, timer, 2_000);
  assert.deepEqual(events, [{ type: "thinking", text: "考え", parent: "tu1" }]);
});

test("サブエージェントが動いたモデル: そのサブエージェントの最初の記録にだけ付ける（メインエージェントの記録には付けない）", () => {
  const { events, cb } = recorder();
  const state = createMessageState();
  const from = (model: string, content: object[], parent: string | null) =>
    ({ type: "assistant", parent_tool_use_id: parent, message: { model, content, usage: {} } }) as unknown as SDKMessage;
  emitSdkMessage(from("claude-main", [{ type: "text", text: "頼みます" }], null), cb, state, 0);
  emitSdkMessage(from("claude-sub", [{ type: "text", text: "見ます" }, { type: "tool_use", id: "c1", name: "Read", input: {} }], "tu1"), cb, state, 0);
  emitSdkMessage(from("claude-sub", [{ type: "text", text: "続き" }], "tu1"), cb, state, 0);
  emitSdkMessage(from("claude-other", [{ type: "tool_use", id: "c2", name: "Grep", input: {} }], "tu2"), cb, state, 0);
  assert.deepEqual(events, [
    { type: "text", text: "頼みます" },
    { type: "text", text: "見ます", parent: "tu1", model: "claude-sub" },
    { type: "tool_use", id: "c1", name: "Read", input: {}, parent: "tu1" },
    { type: "text", text: "続き", parent: "tu1" },
    { type: "tool_use", id: "c2", name: "Grep", input: {}, parent: "tu2", model: "claude-other" },
  ]);
});

test("ツールの入力: メインエージェントのツールの入力を書き始めた・書き終えたを知らせる（サブエージェントのものは知らせない）", () => {
  const { cb } = recorder();
  const streaming: [string, boolean][] = [];
  cb.toolInputStreaming = (name, active) => streaming.push([name, active]);
  const state = createMessageState();
  const toolStart = (index: number, name: string, parent: string | null = null) =>
    emitSdkMessage(stream({ type: "content_block_start", index, content_block: { type: "tool_use", id: `t${index}`, name, input: {} } }, parent), cb, state, 0);
  toolStart(0, "Bash");
  toolStart(1, "mcp__kickoff_chat__show_visual", "tu1");
  toolStart(2, "mcp__kickoff_chat__show_visual");
  toolStart(3, "mcp__kickoff_chat__update_visual");
  emitSdkMessage(stream({ type: "content_block_stop", index: 2 }), cb, state, 0);
  emitSdkMessage(stream({ type: "content_block_stop", index: 0 }), cb, state, 0);
  emitSdkMessage(stream({ type: "content_block_stop", index: 3 }), cb, state, 0);
  assert.deepEqual(streaming, [
    ["Bash", true],
    ["mcp__kickoff_chat__show_visual", true],
    ["mcp__kickoff_chat__update_visual", true],
    ["mcp__kickoff_chat__show_visual", false],
    ["Bash", false],
    ["mcp__kickoff_chat__update_visual", false],
  ]);
});

test("タスク: サブエージェント（local_agent・種類のない古い CLI）だけを記録し、裏のコマンドなどの開始・途中経過・終了は除く", () => {
  const { events, cb } = recorder();
  const progress: unknown[] = [];
  cb.subagentProgress = (p) => progress.push(p);
  const state = createMessageState();
  const system = (m: object) => ({ type: "system", ...m }) as unknown as SDKMessage;
  emitSdkMessage(system({ subtype: "task_started", task_id: "b1", tool_use_id: "bash1", description: "npm run dev", task_type: "local_bash" }), cb, state);
  emitSdkMessage(system({ subtype: "task_progress", task_id: "b1", description: "", usage: { total_tokens: 0, tool_uses: 0, duration_ms: 1 } }), cb, state);
  emitSdkMessage(system({ subtype: "task_notification", task_id: "b1", status: "failed", summary: "exit 1" }), cb, state);
  emitSdkMessage(system({ subtype: "task_started", task_id: "a1", tool_use_id: "agent1", description: "調査", task_type: "local_agent" }), cb, state);
  emitSdkMessage(system({ subtype: "task_started", task_id: "a2", tool_use_id: "agent2", description: "古い CLI" }), cb, state);
  emitSdkMessage(system({ subtype: "task_notification", task_id: "a1", tool_use_id: "agent1", status: "completed", summary: "済み" }), cb, state);
  assert.deepEqual(
    events.map((e) => (e.type === "subagent" ? [e.task_id, e.status] : e.type)),
    [["a1", "running"], ["a2", "running"], ["a1", "completed"]],
  );
  assert.deepEqual(progress, []);
});

test("タスク: 再開したプロセスが前の実行の残りを閉じた知らせ（unfinished_at_resume）は、サブエージェントも裏のコマンドも記録しない", () => {
  const { events, cb } = recorder();
  const state = createMessageState();
  const system = (m: object) => ({ type: "system", ...m }) as unknown as SDKMessage;
  emitSdkMessage(system({ subtype: "task_notification", task_id: "a0", tool_use_id: "agent0", status: "stopped", reason: "unfinished_at_resume", task_type: "local_agent", summary: "" }), cb, state);
  emitSdkMessage(system({ subtype: "task_notification", task_id: "b0", status: "stopped", reason: "unfinished_at_resume", summary: "" }), cb, state);
  emitSdkMessage(system({ subtype: "task_notification", task_id: "a1", tool_use_id: "agent1", status: "completed", summary: "済み" }), cb, state);
  assert.deepEqual(
    events.map((e) => (e.type === "subagent" ? [e.task_id, e.status] : e.type)),
    [["a1", "completed"]],
  );
});

test("圧縮: status の知らせで圧縮の始まりと終わりを 1 回ずつ知らせ（途中の requesting では終わらない）、失敗したら理由を渡す（記録にはしない。残すかはコアが決める）。区切りはかかった時間も記録する", () => {
  const { events, cb } = recorder();
  const changes: boolean[] = [];
  const failures: (string | null)[] = [];
  cb.compacting = (active) => changes.push(active);
  cb.compactFailed = (reason) => failures.push(reason);
  const state = createMessageState();
  const status = (s: string | null, extra: object = {}) => ({ type: "system", subtype: "status", status: s, ...extra }) as unknown as SDKMessage;
  emitSdkMessage(status("requesting"), cb, state);
  emitSdkMessage(status("compacting"), cb, state);
  emitSdkMessage(status("compacting"), cb, state);
  emitSdkMessage(status(null, { compact_result: "failed", compact_error: "too long" }), cb, state);
  // 圧縮の区切りが先に届いたときも終わりとして扱い、そのあとの status では重ねて知らせない
  emitSdkMessage(status("compacting"), cb, state);
  emitSdkMessage({ type: "system", subtype: "compact_boundary", compact_metadata: { trigger: "auto", pre_tokens: 150_000, post_tokens: 20_000, duration_ms: 53_000 } } as unknown as SDKMessage, cb, state);
  emitSdkMessage(status(null, { compact_result: "success" }), cb, state);
  // 理由のない失敗は null
  emitSdkMessage(status("compacting"), cb, state);
  emitSdkMessage(status(null, { compact_result: "failed" }), cb, state);
  // 圧縮の途中に API の問い合わせ（requesting）が挟まっても、終わりの知らせまで圧縮中のまま
  emitSdkMessage(status("compacting"), cb, state);
  emitSdkMessage(status("requesting"), cb, state);
  emitSdkMessage(status("compacting", { compact_output_chars: 1200 }), cb, state);
  emitSdkMessage(status(null, { compact_result: "success" }), cb, state);
  // 成功しても区切りが届くまでは圧縮中のまま。区切りが来ないままメインの返答が始まったら終わり（サブエージェントの返答では終わらない）
  const reply = (parent: string | null) => ({ type: "assistant", parent_tool_use_id: parent, message: { id: "a", model: "m", content: [] } }) as unknown as SDKMessage;
  emitSdkMessage(reply("tool-1"), cb, state);
  assert.equal(changes.at(-1), true);
  emitSdkMessage(reply(null), cb, state);
  assert.deepEqual(changes, [true, false, true, false, true, false, true, false]);
  assert.deepEqual(failures, ["too long", null]);
  assert.deepEqual(events, [{ type: "compact", trigger: "auto", pre_tokens: 150_000, post_tokens: 20_000, duration_ms: 53_000 }]);
});

test("圧縮の知らせの順: Claude Code は成功の status を区切りより先に送るが、要約の記録を出してから圧縮中を外す（預かった「いま」が圧縮後指示より先に伝わらないように）", () => {
  const order: string[] = [];
  const { cb } = recorder();
  cb.compacting = (active) => order.push(active ? "始まり" : "終わり");
  cb.emit = (event) => order.push(event.type);
  const state = createMessageState();
  const system = (extra: object) => emitSdkMessage({ type: "system", ...extra } as unknown as SDKMessage, cb, state);
  for (const trigger of ["auto", "manual"]) {
    system({ subtype: "status", status: "compacting" });
    system({ subtype: "status", status: null, compact_result: "success" });
    system({ subtype: "compact_boundary", compact_metadata: { trigger, pre_tokens: 70_000, post_tokens: 2_000 } });
  }
  assert.deepEqual(order, ["始まり", "compact", "終わり", "始まり", "compact", "終わり"]);
});
