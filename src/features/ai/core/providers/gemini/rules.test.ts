// 利用者が agy に保存した許可の規則への守りを偽の agy で確かめる（本物の agy・利用者の ~/.gemini は使わない。HOME は一時フォルダ）:
// 始める前に規則を見て止める（rules.ts）と、権限の頼みなしに動いた呼び出しで止める（acp/unasked.ts）
import fs from "node:fs";
import path from "node:path";
import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyParams, agyPermission, guardedRun, onPrompt, tick, update } from "@/features/ai/core/providers/testing/acp";
import { geminiProvider } from "./provider";
import { agyUnaskedRules } from "./rules";

/** 一時の HOME に agy の CLI の設定を置く（settings が null なら置かない） */
function homeWith(settings: unknown | null): string {
  const home = tempDir({ real: true });
  vi.stubEnv("HOME", home);
  fs.mkdirSync(path.join(home, ".gemini", "antigravity-cli"), { recursive: true });
  if (settings !== null) fs.writeFileSync(path.join(home, ".gemini", "antigravity-cli", "settings.json"), JSON.stringify(settings));
  return home;
}

const done = (id: string, call: Record<string, unknown>) => [
  { sessionUpdate: "tool_call", toolCallId: id, status: "in_progress", ...call },
  { sessionUpdate: "tool_call_update", toolCallId: id, status: "completed" },
];

test("agy の設定の、許可を聞かずに動かす規則: permissions.allow が空でないか、toolPermission が聞く値（request-review・strict）でないとき", () => {
  assert.deepEqual(agyUnaskedRules({ permissions: { allow: ["command(echo)", "write_file(*)"], deny: ["command(rm)"] } }), ["permissions.allow の 2 件"]);
  assert.deepEqual(agyUnaskedRules({ toolPermission: "always-proceed" }), ['toolPermission の "always-proceed"']);
  assert.deepEqual(agyUnaskedRules({ toolPermission: "proceed-in-sandbox", permissions: { allow: ["read_file(*)"] } }), ["permissions.allow の 1 件", 'toolPermission の "proceed-in-sandbox"']);
  for (const quiet of [{}, { toolPermission: "request-review" }, { toolPermission: "strict" }, { permissions: { allow: [], deny: ["command(rm)"], ask: ["command(git)"] } }, null, "x"]) {
    assert.deepEqual(agyUnaskedRules(quiet), [], JSON.stringify(quiet));
  }
});

test("Gemini（agy）の保存した許可の規則: あれば agy を起動せずに理由を返す（実行も 1 回だけ聞くも）。deny・ask だけ・壊れた設定は止めない", async () => {
  homeWith({ permissions: { allow: ["command(echo)"] }, toolPermission: "always-proceed" });
  const agent = agyAgent();
  const result = await geminiProvider({ spawn: agent.spawn }).run(agyParams(), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "failed");
  assert.match(String(result.error), /^Gemini（Antigravity） の設定（~\/\.gemini\/antigravity-cli\/settings\.json）に、許可を聞かずに動かす規則（permissions\.allow の 1 件・toolPermission の "always-proceed"）があります/);
  await assert.rejects(geminiProvider({ spawn: agent.spawn }).ask("名前を付けて"), /許可を聞かずに動かす規則/);
  assert.equal(agent.spawned.length, 0);

  for (const settings of [{ permissions: { deny: ["command(rm)"], ask: ["command(git)"] }, toolPermission: "strict" }, null]) {
    const home = homeWith(settings);
    if (settings === null) fs.writeFileSync(path.join(home, ".gemini", "antigravity-cli", "settings.json"), "{ 壊れた");
    const quiet = agyAgent();
    assert.equal((await geminiProvider({ spawn: quiet.spawn }).run(agyParams(), recorder().cb, new AbortController().signal)).status, "completed");
  }
});

test("Gemini（agy）の頼みなしに動いた呼び出し: 流す・書く呼び出しが権限の頼みなしに completed になったら、作業を止めて理由を返す", async () => {
  homeWith(null);
  const agent = agyAgent();
  agent.handle("session/prompt", async (_p, s) => {
    for (const u of done("c1", { title: "echo hi", kind: "execute", rawInput: { command: "echo hi" } })) update(s, u);
    await agent.waitFor("session/cancel");
    return { stopReason: "cancelled" };
  });
  const result = await guardedRun(geminiProvider({ spawn: agent.spawn }), agyParams(), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "failed");
  assert.match(String(result.error), /^Gemini（Antigravity） が、Kickoff に許可を聞かずに「echo hi」を実行したので、作業を止めました/);
});

test("Gemini（agy）の頼みなしに動いた呼び出し: 頼みが来たもの・読む・CLI の内の用事・agy の置き場と一時フォルダの中の編集・場所のない編集・失敗したものでは止めない", async () => {
  const home = homeWith(null);
  const tmp = tempDir({ real: true });
  const agent = agyAgent();
  onPrompt(agent, async (s) => {
    update(s, { sessionUpdate: "tool_call", toolCallId: "a1", title: "npm test", kind: "execute", status: "in_progress", rawInput: { command: "npm test" } });
    await agyPermission(s, { toolCallId: "a1", title: "npm test", kind: "execute", rawInput: { command: "npm test" } });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "a1", status: "completed" });
    const quiet = [
      done("r1", { title: "Read a.ts", kind: "read", locations: [{ path: "/w/a.ts" }] }),
      done("t1", { title: "manage_task", kind: "other", rawInput: {} }),
      done("p1", { title: "Write plan", kind: "edit", locations: [{ path: path.join(home, ".gemini", "antigravity", "brain", "s", "implementation_plan.md") }] }),
      done("t2", { title: "Write scratch", kind: "edit", locations: [{ path: path.join(tmp, "x.txt") }] }),
      done("e1", { title: "Edit", kind: "edit" }),
    ].flat();
    for (const u of quiet) update(s, u);
    update(s, { sessionUpdate: "tool_call", toolCallId: "f1", title: "rm x", kind: "execute", status: "in_progress", rawInput: { command: "rm x" } });
    update(s, { sessionUpdate: "tool_call_update", toolCallId: "f1", status: "failed" });
    await tick();
  });
  const result = await guardedRun(geminiProvider({ spawn: agent.spawn, env: { ...process.env, TMPDIR: tmp } }), agyParams({ permissionMode: "auto" }), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  assert.equal(agent.requests.filter((r) => r.method === "session/cancel").length, 0);
});

test("Gemini（agy）の 1 回だけ聞く: 頼みなしに動いた呼び出しがあれば、会話を止めて投げる（頼みはすべて断るので、動いたものは規則で通ったもの）", async () => {
  homeWith(null);
  const agent = agyAgent({ sessionCapabilities: { delete: {} } });
  agent.handle("session/prompt", async (_p, s) => {
    for (const u of done("c1", { title: "Write notes.md", kind: "edit", locations: [{ path: "/w/notes.md" }] })) update(s, u);
    await agent.waitFor("session/cancel");
    return { stopReason: "cancelled" };
  });
  const provider = geminiProvider({ spawn: agent.spawn, authFor: async () => ({ mode: "api_key", apiKey: "AIza-2" }) });
  await assert.rejects(provider.ask("名前を付けて"), /許可を聞かずに「Write notes\.md」を実行したので/);
});
