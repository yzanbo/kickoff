// 使っている最中に控えに戻す（控えを探す → 確かめる → 止める → 入れ替える、の順と、戻さないとき）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BackupOffer } from "@/foundation/core/db/startFailure";
import { rerunCore, restoreLatestBackup, type RestoreInUseDeps } from "./restoreInUse";

const OFFER: BackupOffer = { name: "控え", at: new Date(2026, 11, 21, 9, 5).getTime() };

function setup(over: { offer?: BackupOffer | null; press?: number; failed?: string | null; blocked?: (string | null)[]; stay?: boolean } = {}) {
  const steps: string[] = [];
  const asked: string[] = [];
  const blocked = [...(over.blocked ?? [])];
  const answers: Record<string, unknown> = { restoreOffer: over.offer === undefined ? OFFER : over.offer, runningChats: [{ id: 1, title: "作業中" }], lingeringWork: 1 };
  const deps: RestoreInUseDeps = {
    core: {
      call: (async (method: string) => (steps.push(method), answers[method])) as RestoreInUseDeps["core"]["call"],
      replace: async (choice, timeoutMs) => (steps.push(`replace ${choice.kind === "restore" ? choice.name : choice.kind} ${timeoutMs}`), over.failed ?? null),
      rerun: async (timeoutMs) => (steps.push(`rerun ${timeoutMs}`), over.failed ?? null),
    },
    gate: { blockedBy: () => blocked.shift() ?? null, hold: (held) => void steps.push(held ? "hold" : "release"), confirmLeave: async () => (steps.push("confirmLeave"), over.stay ? { ok: false } : { ok: true, discard: async () => void steps.push("discard"), undo: async () => void steps.push("undo"), release: () => void steps.push("releaseInput") }) },
    ask: async ({ detail }) => (steps.push("ask"), asked.push(detail), over.press ?? 0),
    stopChildApps: async () => void steps.push("stopChildApps"),
  };
  return { steps, asked, run: () => restoreLatestBackup(deps), rerun: () => rerunCore(deps) };
}

test("控えを探してから作業中の数を数え、確かめてから止めて入れ替える", async () => {
  const t = setup();
  assert.equal(await t.run(), null);
  assert.deepEqual(t.steps, ["restoreOffer", "runningChats", "ask", "confirmLeave", "hold", "lingeringWork", "stopChildApps", "discard", "replace 控え 30000", "releaseInput", "release"]);
  assert.match(t.asked[0], /^作業中のチャット 1 件とターミナルを止めて戻します/);
});

test("使える控えがない・［やめる］・会議の録音中なら、何も止めない", async () => {
  const none = setup({ offer: null });
  assert.equal(await none.run(), "使える控えがありません");
  assert.deepEqual(none.steps, ["restoreOffer"]);
  const cancelled = setup({ press: 1 });
  assert.equal(await cancelled.run(), null);
  assert.equal(cancelled.steps.at(-1), "ask");
  const recording = setup({ blocked: ["録音中"] });
  assert.equal(await recording.run(), "録音中");
  assert.deepEqual(recording.steps, []);
  // 確かめている間に録音が始まった
  const started = setup({ blocked: [null, "録音中"] });
  assert.equal(await started.run(), "録音中");
  assert.deepEqual(started.steps.slice(-5), ["ask", "confirmLeave", "hold", "releaseInput", "release"]);
  // 書きかけの確かめでキャンセルした
  const stay = setup({ stay: true });
  assert.equal(await stay.run(), null);
  assert.equal(stay.steps.at(-1), "confirmLeave");
});

test("入れ替えに失敗したら、捨てた書きかけを戻してから入力を戻す", async () => {
  const t = setup({ failed: "戻せませんでした" });
  assert.equal(await t.run(), "戻せませんでした");
  assert.deepEqual(t.steps.slice(-5), ["discard", "replace 控え 30000", "undo", "releaseInput", "release"]);
});

test("起動し直す: 控えを探さず、同じ手順で確かめて止める。録音中・［やめる］なら止めない", async () => {
  const t = setup();
  assert.equal(await t.rerun(), null);
  assert.deepEqual(t.steps, ["runningChats", "ask", "confirmLeave", "hold", "lingeringWork", "stopChildApps", "discard", "rerun 30000", "releaseInput", "release"]);
  assert.match(t.asked[0], /^作業中のチャット 1 件とターミナルを止めて起動し直します/);
  const recording = setup({ blocked: ["録音中"] });
  assert.equal(await recording.rerun(), "録音中");
  assert.deepEqual(recording.steps, []);
  const cancelled = setup({ press: 1 });
  assert.equal(await cancelled.rerun(), null);
  assert.equal(cancelled.steps.at(-1), "ask");
  const failed = setup({ failed: "起動し直せませんでした" });
  assert.equal(await failed.rerun(), "起動し直せませんでした");
  assert.ok(failed.steps.includes("undo"));
});
