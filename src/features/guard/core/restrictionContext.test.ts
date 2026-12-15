import assert from "node:assert/strict";
import { test } from "vitest";
import { RESTRICTION_RESTORED_NOTICE, restrictionStandingText } from "./restrictionContext";

test("restrictionStandingText: wrapped_sandbox の砂場オン・編集先確認オフでも砂場の制約と矛盾しない", () => {
  const wrapped = restrictionStandingText({ useSandbox: true, editScope: false, planForcedSandbox: false, wrapped: true });
  assert.match(wrapped, /砂場の中で動く/);
  assert.doesNotMatch(wrapped, /外のファイルも確認なしで編集できます/);

  const unwrapped = restrictionStandingText({ useSandbox: true, editScope: false, planForcedSandbox: false, wrapped: false });
  assert.match(unwrapped, /編集先確認はオフ/);

  const plan = restrictionStandingText({ useSandbox: true, editScope: false, planForcedSandbox: true, wrapped: true });
  assert.match(plan, /計画モードの間は一時的に/);
  assert.match(plan, /砂場の中で動く/);

  assert.match(RESTRICTION_RESTORED_NOTICE, /どちらもオンになりました/);
});
