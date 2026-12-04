import { test } from "vitest";
import assert from "node:assert/strict";
import type { AcpLoginProbe } from "./auth";
import { AcpLoginState } from "./loginState";

/** 答えを台本で決める聞き方（聞いた回数を数える） */
function probeOf(answers: (AcpLoginProbe | Error)[]) {
  const probe = Object.assign(
    async (): Promise<AcpLoginProbe> => {
      const next = answers[Math.min(probe.count++, answers.length - 1)];
      if (next instanceof Error) throw next;
      return next;
    },
    { count: 0 },
  );
  return probe;
}

test("ログインしていると分かったら聞き直さない。実行で断られたら、ログインしていないと覚える", async () => {
  let now = 0;
  const probe = probeOf([{ loggedIn: true, plan: "Antigravity Starter Quota" }]);
  const state = new AcpLoginState(probe, () => now);
  assert.deepEqual(await state.current(), { loggedIn: true, plan: "Antigravity Starter Quota" });
  now += 24 * 60 * 60 * 1000;
  await state.current();
  assert.equal(probe.count, 1);
  state.note(false);
  assert.deepEqual(await state.current(), { loggedIn: false });
  assert.equal(probe.count, 1);
});

test("ログインしていない・確かめられなかった答えは 15 秒だけ使い回し、そのあと聞き直す", async () => {
  let now = 0;
  const probe = probeOf([{ loggedIn: false }, new Error("network down"), { loggedIn: true, plan: null }]);
  const state = new AcpLoginState(probe, () => now);
  assert.deepEqual(await state.current(), { loggedIn: false });
  now += 14_999;
  await state.current();
  assert.equal(probe.count, 1);
  now += 1;
  assert.deepEqual(await state.current(), { error: "network down" });
  now += 15_000;
  assert.deepEqual(await state.current(), { loggedIn: true, plan: null });
  assert.equal(probe.count, 3);
});

test("実行で分かったログインは、プランが分からなければ前に分かったプランを残す。忘れたら次に聞き直す", async () => {
  const probe = probeOf([{ loggedIn: true, plan: "Google AI Pro" }, { loggedIn: false }]);
  const state = new AcpLoginState(probe);
  await state.current();
  state.note(true);
  assert.deepEqual(await state.current(), { loggedIn: true, plan: "Google AI Pro" });
  state.note(true, "Google AI Ultra");
  assert.deepEqual(await state.current(), { loggedIn: true, plan: "Google AI Ultra" });
  state.note(null);
  assert.deepEqual(await state.current(), { loggedIn: false });
  assert.equal(probe.count, 2);
});

test("同時に頼まれても 1 回だけ聞く。聞いている間に分かった様子を、古い答えで上書きしない", async () => {
  let release!: (value: AcpLoginProbe) => void;
  let count = 0;
  const state = new AcpLoginState(() => {
    count++;
    return new Promise<AcpLoginProbe>((resolve) => (release = resolve));
  });
  const both = Promise.all([state.current(), state.current()]);
  state.note(true, "Google AI Pro");
  release({ loggedIn: false });
  assert.deepEqual(await both, [
    { loggedIn: true, plan: "Google AI Pro" },
    { loggedIn: true, plan: "Google AI Pro" },
  ]);
  assert.equal(count, 1);
  assert.deepEqual(await state.current(), { loggedIn: true, plan: "Google AI Pro" });
});
