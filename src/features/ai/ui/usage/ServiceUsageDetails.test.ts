import assert from "node:assert/strict";
import { test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ProviderUsage } from "@shared/ai/usage";
import { makeProviderUsage } from "@shared/ai/testing";
import { ServiceUsageDetails } from "./ServiceUsageDetails";

const service = (patch: Partial<ProviderUsage> = {}): ProviderUsage =>
  makeProviderUsage("codex", {
    plan: "plus",
    account: "test@example.com",
    windows: [
      { key: "primary", label: "5時間", utilization: 9, resets_at: "2030-01-01T12:00:00Z" },
      { key: "secondary", label: "週", utilization: 1, resets_at: "2030-01-05T12:00:00Z" },
    ],
    notes: ["クレジット残り 150"],
    fetched_at: "2026-11-17T00:00:00Z",
    ...patch,
  });

const render = (usage: ProviderUsage, error?: string) => renderToStaticMarkup(createElement(ServiceUsageDetails, { service: usage, error }));

test("サービスの詳細（プランの枠でない AI）には全使用枠・アカウント・補足・取得時刻を表示する", () => {
  const html = render(service());
  for (const text of ["5時間", "週", "9%", "1%", "test@example.com", "クレジット残り 150", "時点", "1 分ごとに自動更新"]) {
    assert.ok(html.includes(text), text);
  }
  assert.equal((html.match(/role="meter"/g) ?? []).length, 2);
  assert.ok(!html.includes("meter-inline"));
});

test("更新の通信に失敗しても取得済みの枠を残し、失敗の理由を添える", () => {
  const html = render(service(), "通信に失敗しました");
  assert.ok(html.includes("9%"));
  assert.ok(html.includes("通信に失敗しました"));
  assert.ok(html.includes('class="error small"'));
});

test("取得できないときはエラーやログインが必要な理由を表示する", () => {
  const failed = render(service({ status: "error", windows: [], message: "取得に失敗しました" }));
  assert.ok(failed.includes("取得に失敗しました"));
  assert.ok(failed.includes('class="error small"'));
  const unavailable = render(service({ status: "unavailable", windows: [], message: "Codex にログインしていません" }));
  assert.ok(unavailable.includes("Codex にログインしていません"));
  assert.ok(!unavailable.includes('role="meter"'));
});

test("枠・アカウント・補足がなくても空白だけにせず理由を表示する", () => {
  const html = render(service({ windows: [], account: null, notes: [] }));
  assert.ok(html.includes("使用枠の情報はありません"));
  assert.ok(!html.includes("test@example.com"));
  assert.ok(!html.includes("クレジット"));
});

const panel = (usage: ProviderUsage) => renderToStaticMarkup(createElement(ServiceUsageDetails, { service: usage, variant: "panel" }));

test("設定の Claude: ステータスバーと同じ枠を出す。取れなければ理由、最新の取得の失敗は添える", () => {
  const claude = service({ provider: "claude", plan: "max", account: null, notes: [], windows: [{ key: "five_hour", label: "5時間", utilization: null, resets_at: null }] });
  const ok = panel(claude);
  for (const text of ["Claude Code", "Max", "時点", "Claude から5時間の枠の情報が返っていません"]) assert.ok(ok.includes(text), text);
  assert.ok(panel({ ...claude, error: "timeout" }).includes("最新の取得に失敗: timeout"));
  const unavailable = panel({ ...claude, status: "unavailable" });
  assert.ok(unavailable.includes("API キーで使っている場合は枠がありません") && !unavailable.includes("Max"));
  const failed = panel({ ...claude, status: "unavailable", error: "timeout" });
  assert.ok(failed.includes('class="error small"') && failed.includes("Max"));
});

test("設定の Codex・Gemini（プランの枠の AI）: アカウント・補足（クレジットの残り）も出し、見られないときは AI が返した理由を出す", () => {
  const codex = panel(service());
  for (const text of ["test@example.com", "クレジット残り 150", "9%"]) assert.ok(codex.includes(text), text);
  const loggedOut = panel(service({ provider: "gemini", status: "unavailable", windows: [], message: "Gemini にログインしていません" }));
  assert.ok(loggedOut.includes("Gemini にログインしていません") && !loggedOut.includes("API キーで使っている場合"));
  const weekly = panel(service({ provider: "gemini", plan: null, account: null, notes: [], windows: [{ key: "gemini-weekly", label: "週", utilization: 34, resets_at: null }] }));
  assert.equal((weekly.match(/role="meter"/g) ?? []).length, 1);
  const geminiPro = panel(service({ provider: "gemini", plan: "pro", account: null, notes: [], windows: [{ key: "gemini-weekly", label: "週", utilization: 34, resets_at: null }] }));
  assert.ok(geminiPro.includes("<h3>Gemini（Antigravity）</h3>") && geminiPro.includes("plan-chip") && geminiPro.includes(">Pro<"));
});

test("取得しないサービスも設定に案内を出し、枠のメーターは出さない", () => {
  const html = panel(service({ provider: "gemini", status: "unavailable", windows: [], message: "Google AI Studio で確認してください。" }));
  assert.match(html, /<h3>Gemini（Antigravity）<\/h3>/);
  assert.match(html, /Google AI Studio/);
  assert.doesNotMatch(html, /role="meter"/);
});
