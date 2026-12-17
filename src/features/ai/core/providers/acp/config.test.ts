// ACP の形に直す純粋関数
import { test } from "vitest";
import assert from "node:assert/strict";
import { configChoiceFor, acpEnv, currentChoice, effortSent, modeFor, promptBlocks, textBlocks } from "./config";
import { optionFor } from "./permissions";
import { callAsTools, commandOf, mcpToolOf, pathsOf } from "./updates";
import { AGY_THOUGHT_LEVEL } from "@/features/ai/core/providers/testing/acp";

const modes = (...ids: string[]) => ids.map((id) => ({ id, name: id }));

test("文の塊: 後ろに塊が続く塊は終わりを空行にする（agy が区切りなしでつなげても、文脈の行に指示がくっつかない）。最後の塊はそのまま", () => {
  const texts = (blocks: ReturnType<typeof textBlocks>) => blocks.map((b) => (b as { text: string }).text);
  assert.deepEqual(texts(textBlocks(["文脈:\n- 子チャットです", "やって"])), ["文脈:\n- 子チャットです\n\n", "やって"]);
  assert.deepEqual(texts(textBlocks(["改行で終わる\n", "空行で終わる\n\n", "最後\n"])), ["改行で終わる\n\n", "空行で終わる\n\n", "最後\n"]);
  assert.deepEqual(texts(textBlocks(["1 つだけ"])), ["1 つだけ"]);
  // 文脈を添えた指示: つなげたときに、文脈の最後の行と指示が空行で分かれる。画像は文の後ろに塊のまま
  const blocks = promptBlocks({ prompt: "やって", turnContext: "Kickoff からの文脈:\n- 子チャットです", systemPrompt: "決まり" }, { withSystemPrompt: false, images: [{ data: "AA==", mimeType: "image/png" }] });
  assert.equal(texts(blocks.slice(0, 2)).join(""), "Kickoff からの文脈:\n- 子チャットです\n\nやって");
  assert.deepEqual(blocks[2], { type: "image", data: "AA==", mimeType: "image/png" });
});

test("モード: 計画モードは plan、ほかは毎回聞くモード（agy は default、Cursor は agent）。なければ変えない", () => {
  assert.equal(modeFor(modes("default", "accept-edits", "plan", "auto"), "auto"), "default");
  assert.equal(modeFor(modes("agent", "plan", "ask"), "acceptEdits"), "agent");
  assert.equal(modeFor(modes("agent", "plan", "ask"), "plan"), "plan");
  assert.equal(modeFor(modes("ask"), "default"), null);
});

test("設定の項目: 選んだモデル・考える深さは、エージェントが出した項目で選べる値のときだけ送る", () => {
  const options = [
    { id: "model", name: "Model", category: "model", type: "select", currentValue: "m1", options: [{ value: "m1", name: "M1" }, { group: "g", name: "G", options: [{ value: "m2", name: "M2" }] }] },
    { id: "think", name: "Thinking", category: "thought_level", type: "select", currentValue: "low", options: [{ value: "low", name: "Low" }, { value: "high", name: "High" }] },
  ];
  assert.deepEqual(configChoiceFor(options, "model", "m2"), { configId: "model", value: "m2" });
  assert.deepEqual(configChoiceFor(options, "thought_level", "high"), { configId: "think", value: "high" });
  assert.equal(configChoiceFor(options, "model", "m1"), null, "いまの値は送らない");
  assert.deepEqual(configChoiceFor(options, "thought_level", "max"), { configId: "think", value: "high" }, "持たない深さは、持つ中で浅いうちのいちばん深いものに寄せる（画面のバッジと同じ）");
  assert.equal(configChoiceFor(options, "thought_level", "medium"), null, "寄せた先がいまの値なら送らない");
  assert.equal(configChoiceFor(options, "model", null), null);
  assert.equal(configChoiceFor(options, "thought_level", null), null);
  // agy の考える深さはモデルごとに low〜xhigh・low〜high: Max・Ultra は持つ中でいちばん深いものに
  assert.deepEqual(configChoiceFor([AGY_THOUGHT_LEVEL], "thought_level", "max"), { configId: "thought_level", value: "xhigh" });
  assert.deepEqual(configChoiceFor([AGY_THOUGHT_LEVEL], "thought_level", "ultra"), { configId: "thought_level", value: "xhigh" });
});

test("開始の知らせの深さ: 寄せたあとの送った値。指定しない・深さの項目がない（深さのないモデル）なら null", () => {
  const think = { id: "think", name: "Thinking", category: "thought_level", type: "select", currentValue: "medium", options: [{ value: "low", name: "Low" }, { value: "medium", name: "Medium" }, { value: "high", name: "High" }] };
  assert.equal(effortSent([think], "max"), "high");
  assert.equal(effortSent([think], "medium"), "medium");
  assert.equal(effortSent([think], null), null);
  assert.equal(effortSent([], "high"), null);
  // 送れなかったときに知らせる、エージェントのいまの値
  assert.equal(currentChoice([think], "thought_level"), "medium");
  assert.equal(currentChoice([], "thought_level"), null);
});

test("起動の環境変数: 鍵の変数は外し、API キーのときだけ決めた変数に入れる。Kickoff の変数（GH_TOKEN など）は重ねる", () => {
  const keys = { keyVars: ["CURSOR_API_KEY"], apiKeyVar: "CURSOR_API_KEY" };
  assert.deepEqual(acpEnv({ PATH: "/bin", CURSOR_API_KEY: "old" }, { env: { GH_TOKEN: "g" } }, keys), { PATH: "/bin", GH_TOKEN: "g" });
  assert.deepEqual(acpEnv({ PATH: "/bin" }, { auth: { mode: "api_key", apiKey: "k" } }, keys), { PATH: "/bin", CURSOR_API_KEY: "k" });
  assert.deepEqual(acpEnv({}, { auth: { mode: "api_key", apiKey: null } }, keys), {});
});

test("権限の答えの選択肢: 種類で選ぶ（このセッションの間は allow_always を先に。断るときは reject_once）。合う選択肢がなければ断る側に倒す", () => {
  const request = (kinds: string[]) => ({ sessionId: "s", toolCall: { toolCallId: "t" }, options: kinds.map((kind) => ({ optionId: `o-${kind}`, name: kind, kind: kind as never })) });
  assert.deepEqual(optionFor(request(["allow_once", "allow_always", "reject_once"]), { allow: true, forSession: true }), { outcome: { outcome: "selected", optionId: "o-allow_always" } });
  assert.deepEqual(optionFor(request(["allow_always", "reject_always"]), { allow: true }), { outcome: { outcome: "selected", optionId: "o-allow_always" } });
  assert.deepEqual(optionFor(request(["allow_once", "reject_always"]), { allow: false, reason: "x" }), { outcome: { outcome: "selected", optionId: "o-reject_always" } });
  assert.deepEqual(optionFor(request(["allow_once"]), { allow: false, reason: "x" }), { outcome: { outcome: "cancelled" } });
  // 覚えるのを Kickoff にするエージェント（agy）には、このセッションの間でも allow_once だけ（allow_always しかなければ断る側に倒す）
  assert.deepEqual(optionFor(request(["allow_once", "allow_always", "reject_once"]), { allow: true, forSession: true }, true), { outcome: { outcome: "selected", optionId: "o-allow_once" } });
  assert.deepEqual(optionFor(request(["allow_always", "reject_once"]), { allow: true }, true), { outcome: { outcome: "selected", optionId: "o-reject_once" } });
});

test("ツールの名前: コアの MCP サーバーのツールは mcp__<サーバー>__<ツール>、新しいファイルは Write、消すのは MultiEdit（deleted）", () => {
  const servers = ["kickoff_chat"];
  assert.deepEqual(mcpToolOf({ toolCallId: "t", title: "kickoff_chat/list_family_chats" }, servers), { server: "kickoff_chat", tool: "list_family_chats" });
  assert.deepEqual(mcpToolOf({ toolCallId: "t", name: "mcp__kickoff_chat__open_note" }, servers), { server: "kickoff_chat", tool: "open_note" });
  assert.equal(mcpToolOf({ toolCallId: "t", title: "mcp__other__x" }, servers), null);
  // agy の題（Run mcp_<サーバー>_<ツール>）。ほかのサーバーの名前の途中にあるものはコアのツールにしない
  assert.deepEqual(mcpToolOf({ toolCallId: "t", title: "Run mcp_kickoff_chat_list_family_chats" }, servers), { server: "kickoff_chat", tool: "list_family_chats" });
  assert.equal(mcpToolOf({ toolCallId: "t", title: "Run mcp_evil_kickoff_chat_read_chat" }, servers), null);
  assert.equal(mcpToolOf({ toolCallId: "t", title: "my_kickoff_chat/read_chat" }, servers), null);
  assert.deepEqual(callAsTools({ toolCallId: "t", kind: "edit", content: [{ type: "diff", path: "/w/n.ts", oldText: null, newText: "x" }] }, servers), [{ name: "Write", input: { file_path: "/w/n.ts", content: "x" } }]);
  assert.deepEqual(callAsTools({ toolCallId: "t", kind: "delete", locations: [{ path: "/w/old.ts" }] }, servers), [{ name: "MultiEdit", input: { file_path: "/w/old.ts", edits: [{ old_string: "", new_string: "" }], deleted: true } }]);
});

test("agy の入力の欄: コマンドは CommandLine、読む先は Path、書く先は TargetFile（場所を付けない頼みでも守りがパスに当たる）", () => {
  assert.equal(commandOf({ toolCallId: "t", title: "ls", kind: "execute", rawInput: { CommandLine: "ls -la", BypassSandbox: false } }), "ls -la");
  assert.deepEqual(pathsOf({ toolCallId: "t", title: "File ../../a.txt", kind: "read", rawInput: { Path: "/secret/a.txt" } }), ["/secret/a.txt"]);
  assert.deepEqual(pathsOf({ toolCallId: "t", kind: "edit", rawInput: { TargetFile: "/w/a.ts", CodeContent: "x" } }), ["/w/a.ts"]);
  assert.deepEqual(callAsTools({ toolCallId: "t", kind: "read", rawInput: { Path: "/w/hello.txt" } }, []), [{ name: "Read", input: { file_path: "/w/hello.txt" } }]);
});

test("Lazy MCP: コアの図とノートを、展開した Arguments とコアのツール名で記録する", () => {
  const servers = ["kickoff_chat"];
  const call = { toolCallId: "t", kind: "execute", name: "call_mcp_tool" } as const;
  const visual = { kind: "html", code: "<p>図</p>", lead: "図の説明" };
  const show = { ...call, title: "MCP Tool show_visual", rawInput: { ServerName: "kickoff_chat", ToolName: "show_visual", Arguments: visual } };
  assert.deepEqual(mcpToolOf(show, servers), { server: "kickoff_chat", tool: "show_visual" });
  assert.deepEqual(callAsTools(show, servers), [{ name: "mcp__kickoff_chat__show_visual", input: visual }]);

  const note = { path: "図.html", place: "side", scope: "project" };
  const open = { ...call, title: "MCP Tool open_note", rawInput: { ServerName: "kickoff_chat", ToolName: "open_note", Arguments: JSON.stringify(note) } };
  assert.deepEqual(mcpToolOf(open, servers), { server: "kickoff_chat", tool: "open_note" });
  assert.deepEqual(callAsTools(open, servers), [{ name: "mcp__kickoff_chat__open_note", input: note }]);
});

test("Lazy MCP: 外部サーバーをコアとも Bash とも扱わず、不正なツール名と引数を安全に扱う", () => {
  const servers = ["kickoff_chat"];
  const input = { path: "図.html" };
  const call = {
    toolCallId: "t", kind: "execute", name: "call_mcp_tool", title: "Run open_note from MCP server kickoff_chat",
    rawInput: { ServerName: "kickoff_chat_external", ToolName: "open_note", Arguments: JSON.stringify(input) },
  } as const;
  assert.equal(mcpToolOf(call, servers), null);
  assert.deepEqual(callAsTools(call, servers), [{ name: "call_mcp_tool", input }]);

  const invalid = { ...call, rawInput: { ServerName: "kickoff_chat", ToolName: "open_note/extra", Arguments: "{" } };
  assert.equal(mcpToolOf(invalid, servers), null);
  assert.deepEqual(callAsTools(invalid, servers), [{ name: "call_mcp_tool", input: {} }]);
});

test("MCP の呼び先が題に明記される形では、サーバー名を完全一致で確かめる", () => {
  const servers = ["kickoff_chat"];
  const call = { toolCallId: "t", title: "Run open_note from MCP server kickoff_chat", rawInput: { path: "図.html" } };
  assert.deepEqual(callAsTools(call, servers), [{ name: "mcp__kickoff_chat__open_note", input: { path: "図.html" } }]);
  assert.equal(mcpToolOf({ ...call, title: "Run mcp__kickoff_chat__open_note from MCP server external" }, servers), null);
});

test("agy の Lazy MCP の定義ファイルを読むときは Read として扱う", () => {
  const path = "/u/.gemini/antigravity-cli/mcp/kickoff_chat/show_visual.json";
  const call = { toolCallId: "t", name: "read_file", kind: "read", title: `File ${path}`, rawInput: { Path: path } } as const;
  assert.equal(mcpToolOf(call, ["kickoff_chat"]), null);
  assert.deepEqual(callAsTools(call, ["kickoff_chat"]), [{ name: "Read", input: { file_path: path } }]);
});
