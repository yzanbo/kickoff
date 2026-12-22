// 写す元の会話が AI の側にもうないとき、どの AI でも同じ SessionMissingError になる（ほかの失敗・本体が残っているときはならない）
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { onTestFinished, test, vi } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { fakeClaudeSdk } from "@/features/ai/core/testing/fakeClaudeSdk";
import { fakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import { agyAgent, rpcError } from "@/features/ai/core/providers/testing/acp";
import { ClaudeProvider } from "./claude/provider";
import { CodexProvider } from "./codex/provider";
import { geminiProvider } from "./gemini/provider";
import { SessionMissingError } from "./sessionMissing";

const ID = "00000000-0000-4000-8000-000000000000";

test("Claude: SDK が写せず、会話記録のファイルもなければ SessionMissingError。ファイルがあれば SDK の失敗のまま", async () => {
  const config = tempDir();
  vi.stubEnv("CLAUDE_CONFIG_DIR", config);
  onTestFinished(() => void vi.unstubAllEnvs());
  const dir = join(config, "projects", "-w");
  mkdirSync(dir, { recursive: true });
  const fake = fakeClaudeSdk();
  fake.forkResult = () => {
    throw new Error(`Session ${ID} not found`);
  };
  const provider = new ClaudeProvider({ sdk: fake.sdk, executable: "claude" });
  assert.equal(await provider.sessionExists(ID, ["/w"]), false);
  await assert.rejects(provider.fork(ID, "m1", "/w"), SessionMissingError);
  writeFileSync(join(dir, `${ID}.jsonl`), "{}\n");
  assert.equal(await provider.sessionExists(ID, ["/w"]), true);
  await assert.rejects(provider.fork(ID, "m1", "/w"), (e) => !(e instanceof SessionMissingError));
  // 置き場そのものを読めないときは、ないとは言わない
  vi.stubEnv("CLAUDE_CONFIG_DIR", join(config, "nowhere"));
  assert.equal(await provider.sessionExists(ID, ["/w"]), null);
});

test("Codex: 対象の ID の記録がないと答えたときだけ SessionMissingError", async () => {
  const server = fakeCodexServer();
  const provider = new CodexProvider({ spawn: server.spawn });
  server.handle("thread/fork", () => {
    throw rpcError(`no rollout found for thread id ${ID}`, -32600);
  });
  await assert.rejects(provider.fork(ID, "t1", "/w"), SessionMissingError);
  await assert.rejects(provider.fork("other", "t1", "/w"), (e) => !(e instanceof SessionMissingError));
});

test("Gemini: 写せないと答え、会話の本体（conversations の .db）もないときだけ SessionMissingError", async () => {
  const home = tempDir();
  const agent = agyAgent({ sessionCapabilities: { fork: {} } });
  agent.handle("session/fork", () => {
    throw rpcError(`Session not found: ${ID}`, -32002);
  });
  const provider = geminiProvider({ spawn: agent.spawn, env: { HOME: home } });
  // 会話の置き場がなければ、置き場が変わったのかもしれないので、ないとは言わない
  assert.equal(await provider.sessionExists?.(ID), null);
  await assert.rejects(provider.copySession!(ID, "/w"), (e) => !(e instanceof SessionMissingError));
  const dir = join(home, ".gemini", "antigravity-cli", "conversations");
  mkdirSync(dir, { recursive: true });
  assert.equal(await provider.sessionExists?.(ID), false);
  await assert.rejects(provider.copySession!(ID, "/w"), SessionMissingError);
  writeFileSync(join(dir, `${ID}.db`), "");
  assert.equal(await provider.sessionExists?.(ID), true);
  await assert.rejects(provider.copySession!(ID, "/w"), (e) => !(e instanceof SessionMissingError));
});
