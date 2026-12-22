import assert from "node:assert/strict";
import { test } from "vitest";
import type { SDKControlGetUsageResponse, SDKRateLimitInfo } from "./wire";
import { normalizeUsage, planOfDisplayName } from "./usage";
import { overageInUseOf } from "./wire";

const usage = (subscription_type: string | null) =>
  ({ subscription_type, rate_limits_available: true, rate_limits: { five_hour: { utilization: 10, resets_at: null } } }) as unknown as SDKControlGetUsageResponse;

test("使用枠の変換: SDK が返したプラン種別だけを使う", () => {
  assert.equal(normalizeUsage(usage("max")).plan, "max");
  assert.equal(normalizeUsage(usage(null)).plan, null);
  assert.equal(normalizeUsage(usage("max")).windows[0].utilization, 10);
});

test("使用枠の変換: accountInfo の表示名があれば、そのプラン（Ultra でも /usage は max と答える）", () => {
  assert.equal(normalizeUsage(usage("max"), "Claude Ultra").plan, "ultra");
  assert.equal(normalizeUsage(usage("max"), "Claude Max").plan, "max");
  // 表示名の形が違えば /usage の種別。具体的なプランを表さない語でも上書きしない。種別がない（API キーなど）ときは表示名があっても null
  assert.equal(normalizeUsage(usage("max"), "Max 20x").plan, "max");
  assert.equal(normalizeUsage(usage("max"), "Claude subscription").plan, "max");
  assert.equal(normalizeUsage(usage("pro"), "Claude API").plan, "pro");
  assert.equal(normalizeUsage(usage(null), "Claude Ultra").plan, null);
});

test("planOfDisplayName: \"Claude <名前>\" の名前を小文字で。形が違う・具体的なプラン名でないときは null", () => {
  assert.equal(planOfDisplayName("Claude Ultra"), "ultra");
  assert.equal(planOfDisplayName(" Claude Team "), "team");
  assert.equal(planOfDisplayName("Claude Max 20x"), null);
  assert.equal(planOfDisplayName("Claude subscription"), null);
  assert.equal(planOfDisplayName("Claude API"), null);
  assert.equal(planOfDisplayName(""), null);
  assert.equal(planOfDisplayName(null), null);
});

test("使用枠の変換: 追加の使用枠のオン・オフと、この期間の超過分の額（通貨の最小単位のまま）を写す", () => {
  const res = {
    subscription_type: "max",
    rate_limits_available: true,
    rate_limits: { extra_usage: { is_enabled: true, monthly_limit: 5000, used_credits: 320, utilization: 6.4, currency: "USD" } },
  } as unknown as SDKControlGetUsageResponse;
  assert.deepEqual(normalizeUsage(res).pay_as_you_go, { enabled: true, unlimited: false, balance: null, utilization: 6.4, used: 320, limit: 5000, currency: "USD", spending: null, checked_at: null });
  // 通貨が書いていなければ null。追加の使用枠の情報がなければ null
  const noCurrency = { ...res, rate_limits: { extra_usage: { is_enabled: false, monthly_limit: null, used_credits: null, utilization: null } } } as unknown as SDKControlGetUsageResponse;
  assert.equal(normalizeUsage(noCurrency).pay_as_you_go?.currency, null);
  assert.equal(normalizeUsage(usage("max")).pay_as_you_go, null);
});

test("実行中の使用枠の知らせ: いま超過分で動いているか（isUsingOverage、なければ overageInUse）。書いていなければ null", () => {
  const info = (patch: Partial<SDKRateLimitInfo>): SDKRateLimitInfo => ({ status: "allowed", ...patch });
  assert.equal(overageInUseOf(info({ isUsingOverage: true })), true);
  assert.equal(overageInUseOf(info({ isUsingOverage: false, overageInUse: true })), false);
  assert.equal(overageInUseOf(info({ overageInUse: true })), true);
  assert.equal(overageInUseOf(info({})), null);
});
