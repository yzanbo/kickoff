import assert from "node:assert/strict";
import { test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PayAsYouGo } from "@shared/ai/usage";
import { makePayAsYouGo, makeProviderUsage } from "@shared/ai/testing";
import { PlanUsageDetails } from "./PlanUsageDetails";

const credits = (patch: Partial<PayAsYouGo>): PayAsYouGo => makePayAsYouGo({ currency: null, balance: 150, ...patch });
const codex = (pay: PayAsYouGo | null) => renderToStaticMarkup(createElement(PlanUsageDetails, { usage: makeProviderUsage("codex", { plan: "plus", pay_as_you_go: pay }) }));

test("Codex のクレジット: 残りが減っていれば「クレジット使用中」と減った分、あれば「あり」、なければ出さない", () => {
  const spending = codex(credits({ balance: 142, spending: { since: "2026-11-18T10:00:00Z", from: 150, to: 142 } }));
  for (const text of ["クレジット使用中", "クレジットから引かれて動いています", "クレジットの残り 150 → 142（8 減りました）", "から"]) assert.ok(spending.includes(text), text);
  assert.ok(codex(credits({})).includes("クレジット: あり"));
  assert.ok(!codex(null).includes("usage-overage"));
});
