// 会話の題名の一覧: 続きのページまで読んで CLI を止める・起動のどこで固まっても、時間切れで CLI を止めて終わる
import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { fakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import type { AcpOutsideDeps } from "./agent";
import { acpSessionTitles } from "./sessionList";

function prepare() {
  const agent = fakeAcpAgent();
  const spec: AcpOutsideDeps["spec"] = { id: "gemini", label: "Gemini", args: () => ["acp"], keys: { keyVars: [], apiKeyVar: null }, authMethod: () => "login", installHint: "agy を入れてください" };
  const deps: AcpOutsideDeps = { executable: "agy", spawnFor: () => agent.spawn, spec, baseEnv: {} };
  return { agent, deps, timers: createFakeScheduler() };
}

test("続きのページまで読み、題名のある会話だけを返して、CLI を止める", async () => {
  const t = prepare();
  t.agent.handle("session/list", (p: { cursor?: string }) => (p.cursor ? { sessions: [{ sessionId: "b", cwd: "/", title: "二つ目" }, { sessionId: "c", cwd: "/" }] } : { sessions: [{ sessionId: "a", cwd: "/", title: "一つ目" }], nextCursor: "2" }));
  assert.deepEqual([...(await acpSessionTitles(t.deps, t.timers))], [["a", "一つ目"], ["b", "二つ目"]]);
  assert.equal(t.agent.killed, 1);
});

test("起動の途中・ログイン・一覧のどこで答えなくなっても、時間切れで終わり、CLI を止める", async () => {
  for (const method of ["initialize", "authenticate", "session/list"]) {
    const t = prepare();
    if (method === "authenticate") t.agent.handle("initialize", () => ({ protocolVersion: 1, authMethods: [{ id: "login", name: "ログイン" }] }));
    t.agent.handle(method, () => new Promise(() => {}));
    const waiting = acpSessionTitles(t.deps, t.timers);
    await t.agent.waitFor(method);
    t.timers.advance(30_000);
    await assert.rejects(waiting, /会話の一覧を時間内に返しませんでした/, method);
    assert.ok(t.agent.killed > 0, method);
  }
});

test("ログインの仕方を読んでいる間に時間切れになったら、あとから CLI を起動しない", async () => {
  const t = prepare();
  const auth = Promise.withResolvers<{ mode: "subscription"; apiKey: null }>();
  const waiting = acpSessionTitles({ ...t.deps, authFor: () => auth.promise }, t.timers);
  t.timers.advance(30_000);
  await assert.rejects(waiting, /時間内に/);
  auth.resolve({ mode: "subscription", apiKey: null });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(t.agent.spawned.length, 0);
});
