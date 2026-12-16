// Antigravity サブエージェントの transcript ツール呼び出し・GENERIC 結果の変換基盤の単体テスト
import assert from "node:assert/strict";
import { test } from "vitest";
import { classifyGenericResult, convertAgySubagentTool, decodeToolArgs, stripGenericTimestamps } from "./subagentTools";

test("decodeToolArgs: JSON 文字列とオブジェクトの引数を安全にデコードする", () => {
  assert.deepEqual(decodeToolArgs('{"Path":"/w/a.ts","StartLine":1}'), { Path: "/w/a.ts", StartLine: 1 });
  assert.deepEqual(decodeToolArgs({ Path: "/w/b.ts" }), { Path: "/w/b.ts" });
  assert.deepEqual(decodeToolArgs("{broken"), {});
  assert.deepEqual(decodeToolArgs(null), {});
});

test("convertAgySubagentTool: read_file・run_command・edit_file・write_file・search_web を Kickoff 共通形へ変換する", () => {
  const ctx = { parentConvId: "parent-1", mcpServers: ["kickoff_chat"] };

  assert.deepEqual(convertAgySubagentTool("read_file", '{"Path":"/w/a.ts"}', ctx), {
    name: "Read",
    input: { file_path: "/w/a.ts" },
  });
  assert.deepEqual(convertAgySubagentTool("run_command", { CommandLine: "npm test" }, ctx), {
    name: "Bash",
    input: { command: "npm test" },
  });
  assert.deepEqual(convertAgySubagentTool("run_command", { command: ["git", "status"] }, ctx), {
    name: "Bash",
    input: { command: "git status" },
  });
  assert.deepEqual(
    convertAgySubagentTool("edit_file", JSON.stringify({ Path: "/w/a.ts", Target: "old", Replacement: "new" }), ctx),
    { name: "Edit", input: { file_path: "/w/a.ts", old_string: "old", new_string: "new" } },
  );
  assert.deepEqual(
    convertAgySubagentTool(
      "edit_file",
      { Path: "/w/a.ts", Edits: [{ Target: "a", Replacement: "b" }, { Target: "c", Replacement: "d" }] },
      ctx,
    ),
    { name: "MultiEdit", input: { file_path: "/w/a.ts", edits: [{ old_string: "a", new_string: "b" }, { old_string: "c", new_string: "d" }] } },
  );
  assert.deepEqual(convertAgySubagentTool("edit_file", { TargetFile: "/w/x.ts" }, ctx), {
    name: "Edit",
    input: { file_path: "/w/x.ts" },
  });
  assert.deepEqual(convertAgySubagentTool("write_file", { Path: "/w/new.ts", Content: "hello" }, ctx), {
    name: "Write",
    input: { file_path: "/w/new.ts", content: "hello" },
  });
  assert.deepEqual(convertAgySubagentTool("search_web", { query: "acp protocol" }, ctx), {
    name: "WebSearch",
    input: { query: "acp protocol" },
  });
});

test("convertAgySubagentTool: call_mcp_tool・invoke_subagent・send_message・その他ツールを変換する", () => {
  const ctx = { parentConvId: "parent-1", mcpServers: ["kickoff_chat"] };

  assert.deepEqual(
    convertAgySubagentTool("call_mcp_tool", { ServerName: "kickoff_chat", ToolName: "open_note", Arguments: '{"path":"a.md"}' }, ctx),
    { name: "mcp__kickoff_chat__open_note", input: { path: "a.md" } },
  );
  assert.deepEqual(
    convertAgySubagentTool("call_mcp_tool", { ServerName: "external", ToolName: "fetch", Arguments: { url: "x" } }, ctx),
    { name: "call_mcp_tool", input: { url: "x" } },
  );
  assert.deepEqual(
    convertAgySubagentTool("invoke_subagent", { Role: "Survey", TypeName: "research", Prompt: "調べて" }, ctx),
    {
      name: "Agent",
      input: { description: "Survey", prompt: "調べて", subagent_type: "research" },
      nestedLaunch: { description: "Survey", prompt: "調べて", subagentType: "research" },
    },
  );
  assert.deepEqual(
    convertAgySubagentTool("send_message", { Recipient: "parent-1", Message: "報告全文" }, ctx),
    { name: "SubagentHandback", input: { message: "報告全文" }, handbackMessage: "報告全文" },
  );
  assert.deepEqual(
    convertAgySubagentTool("send_message", { Recipient: "peer-2", Message: "連携" }, ctx),
    { name: "SendMessage", input: { to: "peer-2", message: "連携" } },
  );
  assert.deepEqual(
    convertAgySubagentTool("update_steps", '{"steps":[{"title":"Step","status":"pending"}]}', ctx),
    { name: "update_steps", input: { steps: [{ title: "Step", status: "pending" }] } },
  );
  // 省略形式の transcript.jsonl（truncated_fields: ["tool_calls"]）で二重 JSON 文字列化された Recipient を復元し、
  // transcript_full.jsonl（truncatedToolCalls=false）の通常引用符文字列はそのまま保つ
  assert.deepEqual(
    convertAgySubagentTool(
      "send_message",
      { Recipient: '"parent-1"', Message: '"途中の切り詰め...' },
      { ...ctx, truncatedToolCalls: true },
    ),
    { name: "SubagentHandback", input: { message: '"途中の切り詰め...' }, handbackMessage: '"途中の切り詰め...' },
  );
  assert.deepEqual(
    convertAgySubagentTool("send_message", { Recipient: "parent-1", Message: '"quoted literal"' }, ctx),
    { name: "SubagentHandback", input: { message: '"quoted literal"' }, handbackMessage: '"quoted literal"' },
  );
});

test("stripGenericTimestamps と classifyGenericResult: 先頭メタ時刻の除去と状態・エラー判定を行う", () => {
  assert.equal(
    stripGenericTimestamps("Created At: 2026-12-16T05:00:00+09:00\nCompleted At: 2026-12-16T05:00:02+09:00\nLine 1\nCreated At: body"),
    "Line 1\nCreated At: body",
  );
  assert.equal(stripGenericTimestamps("Created At: 2026-12-16T05:00:00+09:00\nCompleted At: 2026-12-16T05:00:02+09:00"), "");

  assert.deepEqual(classifyGenericResult({ step_index: 2, type: "GENERIC", status: "RUNNING", content: "Created At: x\n" }), {
    pending: true,
    isError: false,
    content: "",
  });
  assert.deepEqual(
    classifyGenericResult({
      step_index: 2,
      type: "GENERIC",
      status: "RUNNING",
      content: "Created At: x\nTool is running as a background task with task id: conv-1/task-2",
    }),
    {
      pending: false,
      isError: false,
      content: "Tool is running as a background task with task id: conv-1/task-2",
    },
  );
  assert.deepEqual(
    classifyGenericResult({
      step_index: 3,
      type: "GENERIC",
      status: "DONE",
      exit_code: 0,
      content: "Created At: 2026-12-16T05:00:00+09:00\nCompleted At: 2026-12-16T05:00:01+09:00\nok",
    }),
    { pending: false, isError: false, content: "ok" },
  );
  assert.deepEqual(
    classifyGenericResult({
      step_index: 4,
      type: "GENERIC",
      status: "DONE",
      exit_code: 2,
      content: "Created At: x\nCompleted At: y\nfail output",
    }),
    { pending: false, isError: true, content: "fail output" },
  );
  assert.deepEqual(
    classifyGenericResult({
      step_index: 5,
      type: "GENERIC",
      status: "ERROR",
      error: "file does not exist",
      content: "Created At: x\nCompleted At: y",
    }),
    { pending: false, isError: true, content: "file does not exist" },
  );
  assert.deepEqual(classifyGenericResult({ step_index: 6, type: "GENERIC", status: "CANCELED", content: "Created At: x" }), {
    pending: false,
    isError: true,
    content: "キャンセルされました",
  });
  assert.deepEqual(
    classifyGenericResult({ step_index: 7, type: "GENERIC", status: "INVALID", error: "invalid arguments", content: "Created At: x" }),
    { pending: false, isError: true, content: "invalid arguments" },
  );
  assert.deepEqual(
    classifyGenericResult({ step_index: 8, type: "GENERIC", status: "DONE", error: "unexpected tool error", content: "Created At: x" }),
    { pending: false, isError: true, content: "unexpected tool error" },
  );
});
