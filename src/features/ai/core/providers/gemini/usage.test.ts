// Gemini（agy）の使用枠: agy usage --json の答えの読み方と、読む前の決まり（偽の agy とコマンドで。本物の agy・アカウントは使わない）
import os from "node:os";
import { test } from "vitest";
import assert from "node:assert/strict";
import { CommandError } from "@/foundation/core/system/exec";
import { agySubscriptionAgent, authRequired } from "@/features/ai/core/providers/testing/acp";
import { readAcpUsage } from "@/features/ai/core/providers/acp/usage";
import { GEMINI_NOT_LOGGED_IN, geminiProvider } from "./provider";
import { agyNotLoggedIn, agyUsageOf } from "./usage";

/** agy 1.5.24 が返した答え（週の枠だけのアカウント。標準出力そのまま） */
const WEEKLY_ONLY = JSON.stringify({
  conversation_id: "",
  status: "SUCCESS",
  response: "Gemini Models\tWeekly Limit Remaining\t66%\t2026-12-11T13:51:35Z\n",
  duration_seconds: 0,
  num_turns: 0,
  usage: { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
  command: {
    name: "usage",
    data: {
      description: "Within each group, models share a weekly limit.",
      groups: [
        {
          name: "Gemini Models",
          description: "Models within this group: Gemini 4 Hydrogen",
          buckets: [{ id: "gemini-weekly", name: "Weekly Limit Remaining", description: "You have used some of your weekly limit.", window: "weekly", remaining_fraction: 0.6572527885437012, reset_time: "2026-12-11T13:51:35Z" }],
        },
      ],
    },
  },
});

/** 偽のコマンドの失敗（runCommand が投げる形） */
const commandFailure = (stderr: string, code: number | null = 1, killed = false) => new CommandError(Object.assign(new Error("Command failed: agy usage --json"), { code, stderr, killed }));

test("agy usage --json: 週の枠だけのプランはその枠だけにし、残りの割合を使った割合にする", () => {
  const usage = agyUsageOf(WEEKLY_ONLY);
  assert.equal(usage?.status, "ok");
  assert.deepEqual(usage?.windows.map((w) => [w.key, w.label, Math.round(w.utilization ?? -1), w.resets_at]), [["gemini-weekly", "週", 34, "2026-12-11T13:51:35.000Z"]]);
  assert.deepEqual([usage?.plan, usage?.account, usage?.pay_as_you_go], [null, null, null]);
});

test("agy usage --json: 組が 2 つ以上なら枠の名前に組を添え、知らない長さは agy の名前のまま。残りがなければ分からない枠", () => {
  const out = JSON.parse(WEEKLY_ONLY) as { command: { data: { groups: unknown[] } } };
  out.command.data.groups = [
    { name: "Gemini Models", buckets: [{ id: "g-5h", window: "5h", remaining_fraction: 0.9 }, { id: "g-week", window: "weekly", remaining_fraction: 0 }] },
    { name: "Claude Models", buckets: [{ id: "c-month", name: "Monthly Limit Remaining", window: "monthly" }] },
  ];
  const usage = agyUsageOf(JSON.stringify(out));
  assert.deepEqual(usage?.windows.map((w) => [w.key, w.label, w.utilization === null ? null : Math.round(w.utilization)]), [
    ["g-5h", "5時間（Gemini）", 10],
    ["g-week", "週（Gemini）", 100],
    ["c-month", "Monthly Limit Remaining（Claude）", null],
  ]);
});

test("agy usage --json: ログインしていない答えは null、ほかの失敗・読めない答えは投げる", () => {
  assert.equal(agyUsageOf(JSON.stringify({ status: "ERROR", response: "You are not logged into Antigravity." })), null);
  assert.equal(agyUsageOf("Print mode: not logged in and no controlling terminal; cannot complete interactive login"), null);
  assert.throws(() => agyUsageOf(JSON.stringify({ status: "ERROR", response: "quota service unavailable" })), /使用枠を返しませんでした（quota service unavailable）/);
  assert.throws(() => agyUsageOf("{"), /読めませんでした/);
  // agy のログの「ログインしていないか会社のログイン」はログインしていない答えにしない
  assert.equal(agyNotLoggedIn("Skipping telemetry propagation because user is not logged in or uses business auth"), false);
});

test("Gemini の使用枠: ログインしていれば一時フォルダで API キーを外して agy usage --json を流す。ログインしていなければ起動しない", async () => {
  const runs: { file: string; args: string[]; cwd?: string; env?: NodeJS.ProcessEnv }[] = [];
  const run = async (file: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) => (runs.push({ file, args, ...opts }), WEEKLY_ONLY);
  const loggedIn = geminiProvider({ spawn: agySubscriptionAgent().spawn, env: { GEMINI_API_KEY: "leak", PATH: "/bin" }, runCommand: run });
  const usage = await loggedIn.usage!();
  assert.deepEqual([usage.status, usage.windows.length], ["ok", 1]);
  assert.deepEqual(runs.map((r) => [r.file, r.args, r.cwd, r.env?.GEMINI_API_KEY, r.env?.PATH]), [["agy", ["usage", "--json"], os.tmpdir(), undefined, "/bin"]]);

  const agent = agySubscriptionAgent();
  agent.handle("session/new", authRequired);
  const loggedOut = geminiProvider({ spawn: agent.spawn, runCommand: run });
  const unavailable = await loggedOut.usage!();
  assert.deepEqual([unavailable.status, unavailable.message, runs.length], ["unavailable", GEMINI_NOT_LOGGED_IN, 1]);
});

test("Gemini の使用枠: agy がログインしていないと断ったら覚えを直し、時間切れ・失敗は CLI のログを出さずに短い理由で投げる", async () => {
  let failure: CommandError = commandFailure("I1205 07:25:03.536967 226 server.go:1] start\nPrint mode: not logged in and no controlling terminal; cannot complete interactive login");
  const provider = geminiProvider({ spawn: agySubscriptionAgent().spawn, runCommand: async () => Promise.reject(failure) });
  assert.equal((await provider.usage!()).message, GEMINI_NOT_LOGGED_IN);
  // 覚えが「ログインしていない」になったので、状態もそう答える（agy に聞き直さない）
  assert.equal((await provider.status()).logged_in, false);

  const base = { id: "gemini" as const, label: "Gemini", executable: "agy", installHint: "入れてください", notLoggedIn: "ログインしていません", env: {}, login: async () => ({ loggedIn: true as const, plan: null }), noteLogin: () => {} };
  const spec = { args: ["usage", "--json"], timeoutMs: 20_000, read: agyUsageOf, notLoggedIn: agyNotLoggedIn, apiKeyMessage: "API キー" };
  failure = commandFailure("I1205 log line\nE1205 another", null, true);
  await assert.rejects(readAcpUsage({ ...base, spec, run: async () => Promise.reject(failure) }), /^Error: Gemini が時間内に使用枠を答えませんでした$/);
  failure = commandFailure("I1205 log line", 2);
  await assert.rejects(readAcpUsage({ ...base, spec, run: async () => Promise.reject(failure) }), /終了コード 2/);
  // 入っていない・確かめられなかった
  assert.equal((await readAcpUsage({ ...base, spec, executable: null })).message, "入れてください");
  await assert.rejects(readAcpUsage({ ...base, spec, login: async () => ({ error: "落ちました" }) }), /ログインの様子を確かめられませんでした: 落ちました/);
});

test("Gemini の使用枠: ログイン状態で分かったプラン名を ProviderUsage.plan へ引き継ぐ（すでに枠側のプランがあれば保つ）", async () => {
  const agent = agySubscriptionAgent();
  agent.handle("session/new", () => ({ sessionId: "ses-1", _meta: { antigravity: { tier: { name: "Google AI Pro" } } } }));
  const provider = geminiProvider({ spawn: agent.spawn, runCommand: async () => WEEKLY_ONLY });
  const usage = await provider.usage!();
  assert.equal(usage.status, "ok");
  assert.equal(usage.plan, "pro");

  const base = { id: "gemini" as const, label: "Gemini", executable: "agy", installHint: "入れてください", notLoggedIn: "ログインしていません", env: {}, noteLogin: () => {}, run: async () => WEEKLY_ONLY };
  const spec = { args: ["usage", "--json"], timeoutMs: 20_000, read: agyUsageOf, notLoggedIn: agyNotLoggedIn, apiKeyMessage: "API キー" };
  assert.equal((await readAcpUsage({ ...base, spec, login: async () => ({ loggedIn: true, plan: "pro" }) })).plan, "pro");
  assert.equal((await readAcpUsage({ ...base, spec: { ...spec, read: (out) => ({ ...agyUsageOf(out)!, plan: "ultra" }) }, login: async () => ({ loggedIn: true, plan: "pro" }) })).plan, "ultra");
  assert.equal((await readAcpUsage({ ...base, spec, login: async () => ({ loggedIn: true, plan: null }) })).plan, null);
});
