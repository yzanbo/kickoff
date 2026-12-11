import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProviderUsage } from "@shared/ai/testing";
import type { ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { accountLine, inlineUsageItems, isDenseStatusBarUsage, planLabel, usageLevel, usageWindowLabel } from "./usage";
import type { UsageGroup } from "./usageGroups";

test("usageLevel: 70% から注意、90% から警告（まだ届いていない 0% は通常）", () => {
  assert.equal(usageLevel(0), "normal");
  assert.equal(usageLevel(69.9), "normal");
  assert.equal(usageLevel(70), "warning");
  assert.equal(usageLevel(89), "warning");
  assert.equal(usageLevel(90), "critical");
  assert.equal(usageLevel(120), "critical");
});

test("planLabel: 知っているプランは決まった表記、知らないものは先頭だけ大文字", () => {
  assert.equal(planLabel("max"), "Max");
  assert.equal(planLabel("TEAM"), "Team");
  assert.equal(planLabel("ultra"), "Ultra");
});

test("accountLine: アカウントとプランを「 ・ 」でつなぐ。片方だけならそれだけ、どちらもなければ空", () => {
  assert.equal(accountLine({ account: "you@example.com", plan: "max" }), "you@example.com ・ Max プラン");
  assert.equal(accountLine({ account: "you@example.com" }), "you@example.com");
  assert.equal(accountLine({ plan: "pro" }), "Pro プラン");
  assert.equal(accountLine({}), "");
});

test("usageWindowLabel: 1 行表示では時間や組名を短縮し、通常表示では分かりやすい表記を維持する", () => {
  assert.equal(usageWindowLabel({ label: "週（Fable）" }), "週 · Fable");
  assert.equal(usageWindowLabel({ label: "週（Fable）" }, true), "Fable");
  assert.equal(usageWindowLabel({ label: "週" }), "週");
  assert.equal(usageWindowLabel({ label: "週" }, true), "週");
  assert.equal(usageWindowLabel({ label: "5時間" }), "5時間");
  assert.equal(usageWindowLabel({ label: "5時間" }, true), "5h");
  assert.equal(usageWindowLabel({ label: "1時間" }, true), "1h");
  assert.equal(usageWindowLabel({ label: "30分" }, true), "30m");
  assert.equal(usageWindowLabel({ label: "5時間（Gemini）" }), "5時間 · Gemini");
  assert.equal(usageWindowLabel({ label: "5時間（Gemini）" }, true), "G 5h");
  assert.equal(usageWindowLabel({ label: "週（Gemini）" }), "週 · Gemini");
  assert.equal(usageWindowLabel({ label: "週（Gemini）" }, true), "G 週");
  assert.equal(usageWindowLabel({ label: "5時間（Claude and GPT）" }), "5時間 · Claude and GPT");
  assert.equal(usageWindowLabel({ label: "5時間（Claude and GPT）" }, true), "C&G 5h");
  assert.equal(usageWindowLabel({ label: "週（Claude and GPT）" }), "週 · Claude and GPT");
  assert.equal(usageWindowLabel({ label: "週（Claude and GPT）" }, true), "C&G 週");
  // 期間でない接頭辞（Copilot のモデル/種別名＋（月））はそのまま残す
  assert.equal(usageWindowLabel({ label: "プレミアムリクエスト（月）" }), "プレミアムリクエスト（月）");
  assert.equal(usageWindowLabel({ label: "プレミアムリクエスト（月）" }, true), "プレミアムリクエスト（月）");
});

test("inlineUsageItems: 情報なし（null）を省きつつ 0% と全枠 null のフォールバック・連続する同組の組名省略を行う", () => {
  const w = (label: string, utilization: number | null) => ({ key: label, label, utilization, resets_at: null });
  const items = (list: Array<readonly [string, number | null]>) =>
    inlineUsageItems(list.map(([label, utilization]) => w(label, utilization))).map((x) => [x.window.label, x.shortLabel] as const);

  // null を省き、0% は残す
  assert.deepEqual(items([["5時間", null], ["週", 0], ["週（Fable）", 15]]), [["週", "週"], ["週（Fable）", "Fable"]]);
  // 全枠 null のときだけそのまま返す・空配列は空のまま
  assert.deepEqual(items([["5時間", null], ["週", null]]), [["5時間", "5h"], ["週", "週"]]);
  assert.deepEqual(inlineUsageItems([]), []);
  // Claude Ultra（5時間＋週＋モデル週枠）と複数モデル週枠
  assert.deepEqual(items([["5時間", 10], ["週", 20], ["週（Fable）", 15]]), [["5時間", "5h"], ["週", "週"], ["週（Fable）", "Fable"]]);
  assert.deepEqual(items([["5時間", 10], ["週", 20], ["週（Fable）", 15], ["週（Sonnet）", 5]]), [
    ["5時間", "5h"],
    ["週", "週"],
    ["週（Fable）", "Fable"],
    ["週（Sonnet）", "Sonnet"],
  ]);
  // Gemini（週→5時間、5時間→週のどちらの順でも同組連続は組名を省く）
  assert.deepEqual(items([["週（Gemini）", 2], ["5時間（Gemini）", 5], ["週（Claude and GPT）", 0], ["5時間（Claude and GPT）", 0]]), [
    ["週（Gemini）", "G 週"],
    ["5時間（Gemini）", "5h"],
    ["週（Claude and GPT）", "C&G 週"],
    ["5時間（Claude and GPT）", "5h"],
  ]);
  assert.deepEqual(items([["5時間（Gemini）", 5], ["週（Gemini）", 2], ["5時間（Claude and GPT）", 0], ["週（Claude and GPT）", 0]]), [
    ["5時間（Gemini）", "G 5h"],
    ["週（Gemini）", "週"],
    ["5時間（Claude and GPT）", "C&G 5h"],
    ["週（Claude and GPT）", "週"],
  ]);
  // 未知の複数期間組で 5時間 が null のため省かれても、残った 週 をモデル名のみにしない
  assert.deepEqual(items([["5時間（Foo）", null], ["週（Foo）", 40]]), [["週（Foo）", "Foo 週"]]);
  assert.deepEqual(items([["5時間（Gemini）", null], ["週（Gemini）", 2], ["5時間（Claude and GPT）", null], ["週（Claude and GPT）", 0]]), [
    ["週（Gemini）", "G 週"],
    ["週（Claude and GPT）", "C&G 週"],
  ]);
  // 未知の「X and Y」形式も短縮する
  assert.deepEqual(items([["5時間（Alpha and Beta）", 10], ["週（Alpha and Beta）", 20]]), [
    ["5時間（Alpha and Beta）", "A&B 5h"],
    ["週（Alpha and Beta）", "週"],
  ]);
});

test("isDenseStatusBarUsage: 3 AI 以上、または 2 AI でも表示メーターが 5 つ以上なら密と判定する", () => {
  const w = (label: string, utilization: number | null) => ({ key: label, label, utilization, resets_at: null });
  const plan = (provider: ProviderId, windows: ReturnType<typeof w>[]): ProviderUsage =>
    makeProviderUsage(provider, { status: "ok", windows });
  const mapOf = (entries: Partial<Record<ProviderId, ProviderUsage>>) => (id: ProviderId) => entries[id];

  // 3 AI 以上なら枠数にかかわらず密
  assert.equal(
    isDenseStatusBarUsage(
      [
        { provider: "claude", kind: "plan" },
        { provider: "codex", kind: "plan" },
        { provider: "gemini", kind: "plan" },
      ],
      mapOf({ claude: plan("claude", [w("5時間", 10)]), codex: plan("codex", [w("5時間", 20)]), gemini: plan("gemini", [w("週", 30)]) }),
    ),
    true,
  );

  // 2 AI で有効メーターが 5 つ（1 + 4）→ 密
  assert.equal(
    isDenseStatusBarUsage(
      [
        { provider: "claude", kind: "plan" },
        { provider: "gemini", kind: "plan" },
      ],
      mapOf({
        claude: plan("claude", [w("5時間", 10)]),
        gemini: plan("gemini", [w("週（Gemini）", 2), w("5時間（Gemini）", 5), w("週（Claude and GPT）", 0), w("5時間（Claude and GPT）", 0)]),
      }),
    ),
    true,
  );

  // 2 AI で元は 5 枠あっても null を省いて 4 枠以下なら密でない
  assert.equal(
    isDenseStatusBarUsage(
      [
        { provider: "claude", kind: "plan" },
        { provider: "codex", kind: "plan" },
      ],
      mapOf({
        claude: plan("claude", [w("5時間", null), w("週", 93), w("週（Fable）", 15)]),
        codex: plan("codex", [w("5時間", 9), w("週", 2)]),
      }),
    ),
    false,
  );

  // service / pay / missing が混在するケース（service 3 + plan 2 = 5 → 密）
  const serviceGroup: UsageGroup = {
    provider: "copilot",
    kind: "service",
    service: makeProviderUsage("copilot", { windows: [w("a", 1), w("b", 2), w("c", 3)] }),
  };
  assert.equal(
    isDenseStatusBarUsage(
      [{ provider: "claude", kind: "plan" }, serviceGroup],
      mapOf({ claude: plan("claude", [w("5時間", 10), w("週", 20)]) }),
    ),
    true,
  );
  // 2 AI（pay + missing）で 0 枠 → false
  assert.equal(
    isDenseStatusBarUsage(
      [
        { provider: "claude", kind: "pay" },
        { provider: "cursor", kind: "missing" },
      ],
      mapOf({}),
    ),
    false,
  );
});
