import assert from "node:assert/strict";
import { test } from "vitest";
import type { ProviderUsage } from "@shared/ai/usage";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { planUsageStore } from "./usage";

test("1 分ごとの使用状況の通知は、ステータスバーと詳細が共有するその AI の値を更新する（ほかの AI の知らせでは変えない）", () => {
  const initial: ProviderUsage = {
    provider: "claude", status: "ok", plan: "max", account: null,
    windows: [
      { key: "five_hour", label: "5時間", utilization: 10, resets_at: null },
      { key: "seven_day", label: "週", utilization: 20, resets_at: null },
    ],
    notes: [], pay_as_you_go: null, fetched_at: "2026-11-17T00:00:00Z",
  };
  const gemini: ProviderUsage = { ...initial, provider: "gemini", plan: null, windows: [{ key: "gemini-weekly", label: "週", utilization: 34, resets_at: null }] };
  planUsageStore.set("claude", initial);
  planUsageStore.set("gemini", gemini);
  const updated = { ...initial, windows: [initial.windows[0]!, { ...initial.windows[1]!, utilization: 30 }], fetched_at: "2026-11-17T00:01:00Z" };
  let notifications = 0;
  const unsubscribe = planUsageStore.subscribe("claude", () => notifications++);
  try {
    publishServerEvent({ type: "usage", usage: updated });
    assert.equal(planUsageStore.get("claude").data, updated);
    assert.equal(planUsageStore.get("gemini").data, gemini);
    assert.equal(notifications, 1);
    publishServerEvent({ type: "usage", usage: { ...updated, provider: "codex" } });
    assert.equal(planUsageStore.get("claude").data, updated);
    const geminiUpdated = { ...gemini, fetched_at: "2026-11-17T00:01:00Z" };
    publishServerEvent({ type: "usage", usage: geminiUpdated });
    assert.equal(planUsageStore.get("gemini").data, geminiUpdated);
    assert.equal(notifications, 1);
  } finally {
    unsubscribe();
    planUsageStore.drop("claude");
    planUsageStore.drop("gemini");
  }
});
