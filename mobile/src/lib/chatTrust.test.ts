import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { ChatTrust } from "@shared/projectTrust/contract";
import { applyTrustEvent, trustDeps } from "./chatTrust";

test("trustDeps: 作業の始まり・終わりと、作業場所の移動で読み直す（本体は null・undefined のどちらでも同じ）", () => {
  const key = (...a: Parameters<typeof trustDeps>) => JSON.stringify(trustDeps(...a));
  assert.equal(key(false, null), key(false, undefined));
  assert.equal(new Set([key(false, null), key(true, null), key(false, "/w/a"), key(false, "/w/b")]).size, 4);
});

test("applyTrustEvent: 同じプロジェクトの信頼と、このチャットの MCP の様子だけを入れ替える（読む前なら何もしない）", () => {
  const value = { trust: { project_id: 1, state: "unknown" }, found: {}, stopped: [], servers: [] } as unknown as ChatTrust;
  const trust = (project_id: number) => ({ type: "project_trust", trust: { project_id, state: "trusted" } }) as unknown as BusEvent;
  const mcps = (chat_id: number) => ({ type: "chat_mcps", chat_id, stopped: ["a"], servers: [] }) as unknown as BusEvent;
  assert.equal(applyTrustEvent(null, 7, trust(1)), null);
  assert.equal(applyTrustEvent(value, 7, trust(2)), value);
  assert.equal(applyTrustEvent(value, 7, mcps(8)), value);
  assert.deepEqual(applyTrustEvent(value, 7, trust(1))?.trust, { project_id: 1, state: "trusted" });
  assert.deepEqual(applyTrustEvent(value, 7, mcps(7))?.stopped, ["a"]);
});
