// ACP の形に直す純粋関数
import { test } from "vitest";
import assert from "node:assert/strict";
import { configChoiceFor, acpEnv, currentChoice, effortSent, modeFor } from "./config";
import { optionFor } from "./permissions";
import { callAsTools, commandOf, mcpToolOf, pathsOf } from "./updates";
import { AGY_THOUGHT_LEVEL } from "@/features/ai/core/providers/testing/acp";

const modes = (...ids: string[]) => ids.map((id) => ({ id, name: id }));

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
