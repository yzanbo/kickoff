import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProviderStatus, makeProviderUsage } from "@shared/ai/testing";
import { API_KEY_NO_PLAN_TEXT, servicePanelView } from "./servicePanelModel";

const failed = (provider: "claude" | "codex" | "gemini" | "copilot" | "cursor", message?: string) =>
  makeProviderUsage(provider, { status: "unavailable", plan: "max", account: "a@example.com", ...(message ? { message } : {}) });

test("使える AI が入っていない・ログインしていないときは、理由を 1 行にして「接続を開く」を出す（枠・プラン・アカウントは出さない）", () => {
  const missing = servicePanelView(failed("claude"), makeProviderStatus("claude", { installed: false, logged_in: false }), false);
  assert.deepEqual(missing, { status: "unavailable", plan: null, account: null, windows: [], notes: [], message: "Claude Code が見つかりません", connect: true });
  const loggedOut = servicePanelView(makeProviderUsage("codex", { status: "error", message: "boom" }), makeProviderStatus("codex", { logged_in: false }), false);
  assert.equal(loggedOut.message, "Codex にログインしていません");
  assert.equal(loggedOut.connect, true);
  assert.equal(loggedOut.status, "unavailable");
});

test("API キーで使っているときは、プランの枠がない理由だけで「接続を開く」は出さない（AI が返した文があればそちら）", () => {
  const claude = servicePanelView(failed("claude"), makeProviderStatus("claude", { auth_mode: "api_key" }), false);
  assert.equal(claude.message, API_KEY_NO_PLAN_TEXT);
  assert.equal(claude.connect, false);
  const gemini = servicePanelView(failed("gemini", "Google AI Studio で確認してください。"), makeProviderStatus("gemini", { auth_mode: "api_key", logged_in: false }), false);
  assert.equal(gemini.message, "Google AI Studio で確認してください。");
  assert.equal(gemini.connect, false);
});

test("入っていてログインしているのに取れないときと、CLI の状態がまだ届いていないときは、いままでどおり AI が返した理由（なければ決まりの文）", () => {
  const known = servicePanelView(failed("gemini", "Gemini の使用枠を取得できません"), makeProviderStatus("gemini"), false);
  assert.equal(known.message, "Gemini の使用枠を取得できません");
  assert.equal(known.connect, false);
  const notYet = servicePanelView(failed("claude"), undefined, false);
  assert.match(notYet.message ?? "", /API キーで使っている場合は枠がありません/);
  assert.equal(notYet.connect, false);
});

test("取れているときは、CLI の状態によらず枠を出し、案内は出さない", () => {
  const ok = makeProviderUsage("claude", { plan: "max", windows: [{ key: "five_hour", label: "5時間", utilization: 3, resets_at: null }] });
  const view = servicePanelView(ok, makeProviderStatus("claude", { logged_in: false }), false);
  assert.equal(view.status, "ok");
  assert.equal(view.windows.length, 1);
  assert.equal(view.connect, false);
  assert.equal(view.message, undefined);
});

test("対応予定の AI は接続を案内しない: 取れた枠は出し、取れなければ理由も出さない", () => {
  const planned = makeProviderStatus("copilot", { implemented: false, installed: false, logged_in: false });
  const none = servicePanelView(failed("copilot", "Copilot にログインしていません。Copilot CLI でログインしてください。"), planned, true);
  assert.deepEqual(none, { status: "unavailable", plan: null, account: null, windows: [], notes: [], connect: false });
  const ok = makeProviderUsage("copilot", { account: "octocat", windows: [{ key: "premium_interactions", label: "月", utilization: 12, resets_at: null }] });
  const shown = servicePanelView(ok, planned, true);
  assert.equal(shown.account, "octocat");
  assert.equal(shown.windows.length, 1);
  assert.equal(shown.connect, false);
});
