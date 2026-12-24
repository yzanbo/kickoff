import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { publishFollow } from "./popoutFollow";
import type { WindowMessageMap } from "@/foundation/ui/navigation/windowBus";

test("publishFollow: いまの写しを送り、元が変わったらまとめて送り直す。やめたら送らない", () => {
  const clock = createFakeScheduler();
  let value = 1;
  const listeners = new Set<() => void>();
  const change = (next: number) => {
    value = next;
    for (const l of listeners) l();
  };
  const follow = { publish: () => value, watch: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)), begin: () => () => {}, apply: () => {} };
  useTestContributions([popoutKinds.item({ kind: "sidebar", fields: {}, label: "", Page: () => null, follow })]);
  const sent: WindowMessageMap["popoutFollow"][] = [];
  const stop = publishFollow("sidebar", (m) => sent.push(m), clock);
  onTestFinished(stop);
  assert.deepEqual(sent, [{ kind: "sidebar", snapshot: 1 }]);
  // 続けて変えても 1 回にまとめる
  change(2);
  change(3);
  assert.equal(sent.length, 1);
  clock.advance(100);
  assert.deepEqual(sent[1], { kind: "sidebar", snapshot: 3 });
  stop();
  change(4);
  clock.advance(100);
  assert.equal(sent.length, 2);
});
