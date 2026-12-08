// Gemini（agy）のログインを偽の agy で確かめる（本物の agy・アカウントは使わない）: サブスクと API キーの起動・ブラウザでのログイン・ログインしているかの確かめと覚え
import { test } from "vitest";
import assert from "node:assert/strict";
import type { FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { acpParams, agySubscriptionAgent, authRequired, promptsOf, rpcError } from "@/features/ai/core/providers/testing/acp";
import { GEMINI_API_KEY_MISSING, GEMINI_NOT_LOGGED_IN, agyPlanOf, geminiProvider } from "./provider";

const AGY_AUTH_METHODS = [
  { id: "oauth-personal", name: "Log in with Google" },
  { id: "gemini-api-key", name: "Gemini API key" },
];

/** 偽の agy（初期化の答えに 1.5.24 と同じログインの方法を出し、会話を閉じられる） */
const agy = (authMethods = AGY_AUTH_METHODS) => agySubscriptionAgent(authMethods);

/** プランの名前を答える session/new（agy 1.5.24 の _meta.antigravity.tier） */
const withTier = (agent: FakeAcpAgent, name: string) => agent.handle("session/new", () => ({ sessionId: "ses-1", _meta: { antigravity: { tier: { name, id: "free-tier" } } } }));

test("Gemini（agy）のサブスク: 起動の環境から API キーを外し、authenticate を呼ばずに agy が保存したログインで動かす", async () => {
  const agent = agy();
  const provider = geminiProvider({ spawn: agent.spawn, env: { GEMINI_API_KEY: "leak", GOOGLE_API_KEY: "leak" } });
  const result = await provider.run(acpParams(), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  assert.equal(agent.spawned[0].env.GEMINI_API_KEY, undefined);
  assert.equal(agent.spawned[0].env.GOOGLE_API_KEY, undefined);
  assert.ok(!agent.requests.some((r) => r.method === "authenticate"));
});

test("Gemini（agy）の API キー: GEMINI_API_KEY と gemini-api-key で認証する。キーがない・agy がその方法を出さないなら、保存したログインに切り替えずに止める", async () => {
  const agent = agy();
  const provider = geminiProvider({ spawn: agent.spawn, env: { GOOGLE_API_KEY: "leak" } });
  const result = await provider.run(acpParams({ auth: { mode: "api_key", apiKey: "AIza-1" } }), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  assert.equal(agent.spawned[0].env.GEMINI_API_KEY, "AIza-1");
  assert.equal(agent.spawned[0].env.GOOGLE_API_KEY, undefined);
  assert.deepEqual(await agent.waitFor("authenticate"), { methodId: "gemini-api-key" });

  const noKey = agy();
  const refused = await geminiProvider({ spawn: noKey.spawn }).run(acpParams({ auth: { mode: "api_key", apiKey: null } }), recorder().cb, new AbortController().signal);
  assert.deepEqual(refused, { status: "failed", sessionId: null, error: GEMINI_API_KEY_MISSING });
  assert.equal(noKey.spawned.length, 0);

  const noMethod = agy([{ id: "oauth-personal", name: "Log in with Google" }]);
  const stopped = await geminiProvider({ spawn: noMethod.spawn }).run(acpParams({ auth: { mode: "api_key", apiKey: "AIza-1" } }), recorder().cb, new AbortController().signal);
  assert.equal(stopped.status, "failed");
  assert.match(stopped.error ?? "", /API キーでの認証（gemini-api-key）を受け付けないので、保存したログインに切り替わらないよう止めました/);
  assert.ok(!noMethod.requests.some((r) => r.method === "session/new"), "会話を始めない");
});

test("Gemini（agy）のブラウザでのログイン: --process-per-session なしの agy acp に authenticate（oauth-personal）を送り、答えたら終わり（URL は返さない）", async () => {
  const agent = agy();
  let answer!: () => void;
  agent.handle("authenticate", () => new Promise<object>((resolve) => (answer = () => resolve({}))));
  const provider = geminiProvider({ spawn: agent.spawn, env: { GEMINI_API_KEY: "leak" } });
  const login = await provider.login!();
  assert.equal(login.authUrl, null);
  assert.deepEqual(agent.spawned[0].args, ["acp"]);
  assert.equal(agent.spawned[0].env.GEMINI_API_KEY, undefined);
  assert.deepEqual(await agent.waitFor("authenticate"), { methodId: "oauth-personal" });
  answer();
  assert.equal(await login.completed, true);
  assert.equal(agent.killed, 1, "終わったら agy を止める");
  // ログインできたと覚えるので、状態を見るのに agy を起動し直さない
  assert.equal((await provider.status()).logged_in, true);
  assert.equal(agent.spawned.length, 1);
});

test("Gemini（agy）のブラウザでのログイン: やめたら agy を止めて「やめた」で終わる。失敗はそのまま、方法を出さなければ始めない", async () => {
  const pending = agy();
  pending.handle("authenticate", () => new Promise(() => {}));
  const login = await geminiProvider({ spawn: pending.spawn }).login!();
  await pending.waitFor("authenticate");
  login.cancel();
  await assert.rejects(login.completed, /ログインをやめました/);
  assert.equal(pending.killed, 1);

  const failing = agy();
  failing.handle("authenticate", () => Promise.reject(new Error("couldn't open a web browser: exec: open")));
  await assert.rejects((await geminiProvider({ spawn: failing.spawn }).login!()).completed, /couldn't open a web browser/);

  const noMethod = agy([{ id: "gemini-api-key", name: "Gemini API key" }]);
  await assert.rejects(geminiProvider({ spawn: noMethod.spawn }).login!(), /ブラウザでのログイン（oauth-personal）を出しませんでした/);
  assert.equal(noMethod.killed, 1);
});

test("Gemini（agy）の状態: 一時フォルダで会話を開けたらログイン済み（正規化したプランと詳細を返し、会話は閉じる）。ログイン済みと分かったら聞き直さない", async () => {
  const agent = agy();
  withTier(agent, "Antigravity Starter Quota");
  const provider = geminiProvider({ spawn: agent.spawn });
  const status = await provider.status();
  assert.equal(status.logged_in, true);
  assert.equal(status.plan, "starter");
  assert.equal(status.detail, "Google のアカウントでログイン済み（starter プラン）");
  assert.deepEqual(agent.spawned[0].args, ["acp"]);
  assert.deepEqual(await agent.waitFor("session/close"), { sessionId: "ses-1" });
  assert.equal(promptsOf(agent).length, 0, "指示は送らない");
  await provider.status();
  assert.equal(agent.spawned.length, 1);

  const noTier = agy();
  const noPlan = await geminiProvider({ spawn: noTier.spawn }).status();
  assert.equal(noPlan.logged_in, true);
  assert.equal(noPlan.plan, undefined);
  assert.equal(noPlan.detail, "Google のアカウントでログイン済み");
});

test("Gemini（agy）の状態: auth_required で断られたらログインしていない（案内の文）。実行が断られたら、聞き直さずにログインしていないと出す", async () => {
  const out = agy();
  out.handle("session/new", authRequired);
  const status = await geminiProvider({ spawn: out.spawn }).status();
  assert.equal(status.logged_in, false);
  assert.equal(status.detail, GEMINI_NOT_LOGGED_IN);

  // ログイン済みだったが、実行で断られた（ターミナルでログアウトしたなど）
  const agent = agy();
  const provider = geminiProvider({ spawn: agent.spawn });
  assert.equal((await provider.status()).logged_in, true);
  agent.handle("session/new", authRequired);
  const result = await provider.run(acpParams(), recorder().cb, new AbortController().signal);
  assert.equal(result.status, "failed");
  assert.equal(result.error, GEMINI_NOT_LOGGED_IN);
  const spawned = agent.spawned.length;
  assert.equal((await provider.status()).logged_in, false);
  assert.equal(agent.spawned.length, spawned, "分かったばかりなので聞き直さない");
  // 名前・要約（1 回だけ聞く）も同じ案内で失敗にする
  await assert.rejects(provider.ask("名前を付けて"), (e: Error) => e.message === GEMINI_NOT_LOGGED_IN);
});

test("Gemini（agy）の状態: 確かめられなければ理由を出す（ログインしていない扱い）", async () => {
  const agent = agy();
  agent.handle("session/new", () => Promise.reject(rpcError("network down", -32603)));
  const status = await geminiProvider({ spawn: agent.spawn }).status();
  assert.equal(status.logged_in, false);
  assert.match(status.detail, /ログイン状態を取得できませんでした: network down/);
});

test("agy のプランの名前: _meta.antigravity.tier.name を読み、小文字のプランの種類に整える（未知はそのまま、ない・形が違うなら null）", () => {
  assert.equal(agyPlanOf({ _meta: { antigravity: { tier: { name: " Google AI Pro ", id: "pro" } } } }), "pro");
  assert.equal(agyPlanOf({ _meta: { antigravity: { tier: { name: "Google AI Ultra", id: "ultra" } } } }), "ultra");
  assert.equal(agyPlanOf({ _meta: { antigravity: { tier: { name: "Antigravity Starter Quota", id: "starter" } } } }), "starter");
  assert.equal(agyPlanOf({ _meta: { antigravity: { tier: { name: "Antigravity Free Quota", id: "free" } } } }), "free");
  assert.equal(agyPlanOf({ _meta: { antigravity: { tier: { name: "Custom Tier", id: "custom" } } } }), "Custom Tier");
  assert.equal(agyPlanOf({}), null);
  assert.equal(agyPlanOf({ _meta: { antigravity: { tier: true } } }), null);
  assert.equal(agyPlanOf({ _meta: { antigravity: { tier: { name: "" } } } }), null);
  assert.equal(agyPlanOf({ _meta: null }), null);
});
