// Codex の手動圧縮と推論の深さ通知の競合（compactOnly・await 中の先行 thread/settings/updated・モデル上限クランプ）
import assert from "node:assert/strict";
import { test } from "vitest";
import { fakeCodexServer, type FakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { chatToolEndpoint, recorder, turnParams } from "@/features/ai/core/providers/testing/contract";
import { CodexProvider } from "./provider";

const params = (extra: Partial<ProviderTurnParams> = {}) => turnParams({ tools: [chatToolEndpoint()], ...extra });
const complete = (s: FakeCodexServer) => s.notify("turn/completed", { threadId: "thr-1", turn: { id: "turn-1", status: "completed", error: null } });

/** thread/start・thread/resume に reasoningEffort を付けつつフック・権限プロファイルの整合を保つテスト用サーバー */
function serverWithReasoning(reasoningEffort: string): FakeCodexServer {
  const server = fakeCodexServer();
  let lastConfig: Record<string, any> = {};
  server.handle("hooks/list", () => {
    const key = "/<session-flags>/config.toml:pre_tool_use:0:0";
    const hooks = (lastConfig["hooks.PreToolUse"] ?? []).flatMap((group: any) =>
      group.hooks.map((h: any) => ({
        key,
        eventName: "preToolUse",
        source: "sessionFlags",
        command: h.command,
        currentHash: "sha256:fake",
        enabled: true,
        trustStatus: lastConfig["hooks.state"]?.[key]?.trusted_hash === "sha256:fake" ? "trusted" : "untrusted",
      })),
    );
    return { data: [{ cwd: "/w", hooks, warnings: [], errors: [] }] };
  });
  const reply = (id: string, p: { permissions?: string | null; config?: Record<string, any> | null }) => {
    lastConfig = p.config ?? {};
    const profileId = p.permissions ?? lastConfig.default_permissions ?? null;
    return { thread: { id }, model: "gpt-fake", reasoningEffort, activePermissionProfile: profileId ? { id: profileId, extends: null } : null };
  };
  server.handle("thread/start", (p) => reply(p.ephemeral ? "thr-probe" : "thr-1", p));
  server.handle("thread/resume", (p) => reply(p.threadId, p));
  return server;
}

const fakeModel = (efforts: string[]) => ({
  id: "gpt-fake",
  model: "gpt-fake",
  displayName: "Fake",
  description: "",
  hidden: false,
  isDefault: true,
  defaultReasoningEffort: "medium",
  supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort, description: "" })),
  serviceTiers: [],
});

test("Codex 手動圧縮（compact: true）: init.effort は null にし、effort 記録を出さない", async () => {
  const server = serverWithReasoning("high");
  server.handle("thread/compact/start", (_p, s) => {
    setImmediate(() => {
      s.notify("item/completed", { threadId: "thr-1", turnId: "turn-1", item: { type: "contextCompaction", id: "cmp-1" } });
    });
    return {};
  });
  const rec = recorder();
  const res = await new CodexProvider({ spawn: server.spawn }).run(
    params({ resumeSessionId: "thr-1", compact: true, effort: "low" }),
    rec.cb,
    new AbortController().signal,
  );
  assert.equal(res.status, "completed");
  const init = rec.events.find((e) => e.type === "init");
  assert.deepEqual(init, { type: "init", session_id: "thr-1", model: "gpt-fake", permission_mode: "default", effort: null });
  assert.equal(rec.events.some((e) => e.type === "effort"), false);
});

test("Codex 推論の深さ: await 中に thread/settings/updated が先行しても古い opened で上書きしない。事前クランプ一致時のみ出し、失敗時の未確定は補わない", async () => {
  // 1) model/list 待ちの間に thread/settings/updated が先行到着しても古い reasoningEffort を上書きしない
  const racing = serverWithReasoning("high");
  racing.handle("model/list", (_p, s) => {
    s.notify("thread/settings/updated", { threadId: "thr-1", threadSettings: { effort: "low" } });
    return { data: [fakeModel(["low", "high"])], nextCursor: null };
  });
  racing.handle("turn/start", (_p, s) => {
    setImmediate(() => complete(s));
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
  const recRace = recorder();
  const resRace = await new CodexProvider({ spawn: racing.spawn }).run(params({ effort: null }), recRace.cb, new AbortController().signal);
  assert.equal(resRace.status, "completed");
  assert.deepEqual(recRace.events.filter((e) => e.type === "effort"), [{ type: "effort", level: "low" }]);

  // 2) モデル一覧で上限へ事前クランプされ opened.reasoningEffort と一致すれば深さを出す
  const clamped = serverWithReasoning("high");
  clamped.handle("model/list", () => ({ data: [fakeModel(["low", "high"])], nextCursor: null }));
  clamped.handle("turn/start", (_p, s) => {
    setImmediate(() => complete(s));
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
  const recClamped = recorder();
  const resClamped = await new CodexProvider({ spawn: clamped.spawn }).run(params({ effort: "xhigh" }), recClamped.cb, new AbortController().signal);
  assert.equal(resClamped.status, "completed");
  assert.deepEqual(recClamped.events.filter((e) => e.type === "effort"), [{ type: "effort", level: "high" }]);

  // 3) model/list 失敗かつサーバー丸め通知なしの場合は推測で補わない
  const unconfirmed = serverWithReasoning("high");
  unconfirmed.handle("model/list", () => Promise.reject(new Error("model/list failed")));
  unconfirmed.handle("turn/start", (_p, s) => {
    setImmediate(() => complete(s));
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
  const recUnconfirmed = recorder();
  const resUnconfirmed = await new CodexProvider({ spawn: unconfirmed.spawn }).run(params({ effort: "xhigh" }), recUnconfirmed.cb, new AbortController().signal);
  assert.equal(resUnconfirmed.status, "completed");
  assert.equal(recUnconfirmed.events.some((e) => e.type === "effort"), false);
});
