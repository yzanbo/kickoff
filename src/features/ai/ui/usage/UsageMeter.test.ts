import assert from "node:assert/strict";
import { test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { makeProviderUsage } from "@shared/ai/testing";
import { PlanUsageDetails } from "./PlanUsageDetails";
import { groupChipText } from "./UsageChip";
import { UsageMeter } from "./UsageMeter";

test("UsageMeter（inline）: shortLabel があれば短い名前を描画しつつ title と読み上げには完全な名前を保つ", () => {
  const win = { key: "g-5h", label: "5時間（Gemini）", utilization: 5, resets_at: null };
  const html = renderToStaticMarkup(createElement(UsageMeter, { window: win, inline: true, shortLabel: "5h" }));
  assert.ok(html.includes('<span class="meter-label">5h</span>'));
  assert.ok(html.includes('title="5時間 · Gemini"'));
  assert.ok(html.includes('aria-label="5時間 · Geminiの使用率"'));

  const defaultShort = renderToStaticMarkup(createElement(UsageMeter, { window: win, inline: true }));
  assert.ok(defaultShort.includes('<span class="meter-label">G 5h</span>'));
  assert.ok(defaultShort.includes('title="5時間 · Gemini"'));
});

test("UsageMeter: 70% で meter-warning、90% で meter-critical クラスが付く", () => {
  const warnHtml = renderToStaticMarkup(createElement(UsageMeter, { window: { key: "w", label: "5時間", utilization: 70, resets_at: null }, inline: true }));
  assert.ok(warnHtml.includes("meter-warning"));
  const critHtml = renderToStaticMarkup(createElement(UsageMeter, { window: { key: "c", label: "週", utilization: 90, resets_at: null }, inline: true }));
  assert.ok(critHtml.includes("meter-critical"));
});

test("groupChipText: Gemini（plan なし）のチップ名が短い「Gemini」になる", () => {
  assert.equal(groupChipText({ provider: "gemini", kind: "plan" }, makeProviderUsage("gemini", { plan: null }), undefined), "Gemini");
  assert.equal(groupChipText({ provider: "gemini", kind: "missing" }, undefined, undefined), "Gemini");
});

test("PlanUsageDetails: 詳細ポップオーバーでは情報なし（utilization === null）の枠も省かず表示する", () => {
  const html = renderToStaticMarkup(
    createElement(PlanUsageDetails, {
      usage: makeProviderUsage("claude", {
        plan: "ultra",
        windows: [
          { key: "five_hour", label: "5時間", utilization: null, resets_at: null },
          { key: "seven_day", label: "週", utilization: 93, resets_at: null },
        ],
      }),
    }),
  );
  assert.ok(html.includes("情報なし"));
  assert.ok(html.includes("5時間"));
  assert.ok(html.includes("93%"));
});
