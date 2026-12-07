import assert from "node:assert/strict";
import { test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { makeProviderUsage } from "@shared/ai/testing";
import { PlanUsageDetails } from "./PlanUsageDetails";
import { groupChipText } from "./UsageChip";
import { UsagePopoverTitle } from "./UsageDetailsPopover";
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

test("groupChipText: 短い AI 名を基準にし、プランがあれば半角スペースで添え、API キーは支払いの印を添える", () => {
  assert.equal(groupChipText({ provider: "claude", kind: "plan" }, makeProviderUsage("claude", { plan: "ultra" })), "Claude Ultra");
  assert.equal(groupChipText({ provider: "codex", kind: "plan" }, makeProviderUsage("codex", { plan: "plus" })), "Codex Plus");
  assert.equal(groupChipText({ provider: "gemini", kind: "plan" }, makeProviderUsage("gemini", { plan: "pro" })), "Gemini Pro");
  assert.equal(groupChipText({ provider: "gemini", kind: "plan" }, makeProviderUsage("gemini", { plan: "starter" })), "Gemini Starter");
  // 初回取得前・プランなしは短い AI 名のみ
  assert.equal(groupChipText({ provider: "claude", kind: "plan" }, undefined), "Claude");
  assert.equal(groupChipText({ provider: "codex", kind: "plan" }, undefined), "Codex");
  assert.equal(groupChipText({ provider: "gemini", kind: "plan" }, undefined), "Gemini");
  assert.equal(groupChipText({ provider: "gemini", kind: "plan" }, makeProviderUsage("gemini", { plan: null })), "Gemini");
  // service / pay / missing
  assert.equal(groupChipText({ provider: "copilot", kind: "service", service: makeProviderUsage("copilot", { plan: "pro" }) }, undefined), "Copilot Pro");
  assert.equal(groupChipText({ provider: "copilot", kind: "service", service: makeProviderUsage("copilot", { plan: null }) }, undefined), "Copilot");
  assert.equal(groupChipText({ provider: "claude", kind: "pay" }, undefined), "Claude · 使った分の支払い");
  assert.equal(groupChipText({ provider: "codex", kind: "pay" }, undefined), "Codex · 使った分の支払い");
  assert.equal(groupChipText({ provider: "gemini", kind: "pay" }, undefined), "Gemini · 使った分の支払い");
  assert.equal(groupChipText({ provider: "copilot", kind: "pay" }, undefined), "Copilot · 使った分の支払い");
  assert.equal(groupChipText({ provider: "gemini", kind: "missing" }, undefined), "Gemini");
  assert.equal(groupChipText({ provider: "copilot", kind: "missing" }, undefined), "Copilot");
});

test("UsagePopoverTitle: 見出しはアイコンと正式名とプランまたは支払いのバッジで、AI 名を二重に出さない", () => {
  const claude = renderToStaticMarkup(
    createElement(UsagePopoverTitle, {
      group: { provider: "claude", kind: "plan" },
      usage: makeProviderUsage("claude", { plan: "ultra" }),
      name: "Claude Code",
    }),
  );
  assert.ok(claude.includes("<span>Claude Code</span>"));
  assert.ok(claude.includes("plan-chip"));
  assert.ok(claude.includes(">Ultra<"));
  assert.equal((claude.match(/Claude/g) ?? []).length, 1);

  const gemini = renderToStaticMarkup(
    createElement(UsagePopoverTitle, {
      group: { provider: "gemini", kind: "plan" },
      usage: makeProviderUsage("gemini", { plan: "pro" }),
      name: "Gemini（Antigravity）",
    }),
  );
  assert.ok(gemini.includes("<span>Gemini（Antigravity）</span>"));
  assert.ok(gemini.includes(">Pro<"));
  assert.equal((gemini.match(/Gemini/g) ?? []).length, 1);

  const beforeLoad = renderToStaticMarkup(
    createElement(UsagePopoverTitle, {
      group: { provider: "claude", kind: "plan" },
      usage: undefined,
      name: "Claude Code",
    }),
  );
  assert.ok(!beforeLoad.includes("plan-chip"));

  const copilotWithPlan = renderToStaticMarkup(
    createElement(UsagePopoverTitle, {
      group: { provider: "copilot", kind: "service", service: makeProviderUsage("copilot", { plan: "pro" }) },
      usage: undefined,
      name: "GitHub Copilot",
    }),
  );
  assert.ok(copilotWithPlan.includes("<span>GitHub Copilot</span>"));
  assert.ok(copilotWithPlan.includes(">Pro<"));

  const copilotNoPlan = renderToStaticMarkup(
    createElement(UsagePopoverTitle, {
      group: { provider: "copilot", kind: "service", service: makeProviderUsage("copilot", { plan: null }) },
      usage: undefined,
      name: "GitHub Copilot",
    }),
  );
  assert.ok(!copilotNoPlan.includes("plan-chip"));

  const pay = renderToStaticMarkup(
    createElement(UsagePopoverTitle, {
      group: { provider: "claude", kind: "pay" },
      usage: undefined,
      name: "Claude Code",
    }),
  );
  assert.ok(pay.includes("<span>Claude Code</span>"));
  assert.ok(pay.includes("usage-popover-pay") && pay.includes("使った分の支払い"));
  assert.ok(!pay.includes("plan-chip"));

  const missing = renderToStaticMarkup(
    createElement(UsagePopoverTitle, {
      group: { provider: "cursor", kind: "missing" },
      usage: undefined,
      name: "Cursor",
    }),
  );
  assert.ok(missing.includes("<span>Cursor</span>"));
  assert.ok(!missing.includes("plan-chip") && !missing.includes("usage-popover-pay"));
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
