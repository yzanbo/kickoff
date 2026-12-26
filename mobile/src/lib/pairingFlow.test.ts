import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import type { PairingClaimResult, PairingPollResult } from "@shared/devices/types";
import { startPairing } from "./pairingFlow";

const CLAIM: PairingClaimResult = { request_id: "r", secret: "s", host_id: "h" };
const APPROVED: PairingPollResult = { status: "approved", token: "t", device_id: 1, host_id: "h" };
const turn = () => new Promise((r) => setImmediate(r));

/** 頼み・待ち・保管の答え方を決めて始め、画面への知らせと本体への頼みを順に覚える */
function start(o: { claim?: Promise<PairingClaimResult>; result?: PairingPollResult; save?: () => Promise<void> } = {}) {
  const log: string[] = [];
  const stop = startPairing(
    {
      claim: () => o.claim ?? Promise.resolve(CLAIM),
      poll: async () => o.result ?? { status: "pending" },
      withdraw: (c) => void log.push(`取り下げ ${c.request_id}`),
      save: async (r) => {
        log.push(`保管 ${r.token}`);
        await o.save?.();
      },
    },
    { claimed: () => log.push("待つ"), told: (e) => e && log.push(e), failed: (m) => log.push(`失敗 ${m}`), done: (id) => log.push(`完了 ${id}`) },
    createFakeScheduler(),
  );
  return { log, stop };
}

test("承認されたらトークンを保管して終わる。保管している間にやめても、取り下げずに保管を終える（画面には知らせない）", async () => {
  const done = start({ result: APPROVED });
  await turn();
  assert.deepEqual(done.log, ["待つ", "保管 t", "完了 h"]);
  let saved!: () => void;
  const left = start({ result: APPROVED, save: () => new Promise((r) => (saved = r)) });
  await turn();
  left.stop();
  saved();
  await turn();
  assert.deepEqual(left.log, ["待つ", "保管 t"]);
});

test("頼みの答えが届く前にやめたら、届いたときに取り下げ、待ち始めない", async () => {
  let answer!: (c: PairingClaimResult) => void;
  const t = start({ claim: new Promise((r) => (answer = r)) });
  t.stop();
  answer(CLAIM);
  await turn();
  assert.deepEqual(t.log, ["取り下げ r"]);
});

test("Mac の答えを待つ間にやめたら、1 回だけ取り下げる", async () => {
  const t = start();
  await turn();
  t.stop();
  t.stop();
  assert.deepEqual(t.log, ["待つ", "取り下げ r"]);
});

test("期限切れ（承認の答えが失われたときも）と保管の失敗では、本体の頼みと端末を取り下げてから知らせる。断られたら知らせるだけ", async () => {
  const expired = start({ result: { status: "expired" } });
  const broken = start({ result: APPROVED, save: () => Promise.reject(new Error("保管庫")) });
  const denied = start({ result: { status: "denied" } });
  const refused = start({ claim: Promise.reject(new Error("番号が違います")) });
  await turn();
  assert.deepEqual(expired.log, ["待つ", "取り下げ r", "失敗 期限が切れました。Mac の画面で番号を出し直してください"]);
  assert.deepEqual(broken.log, ["待つ", "保管 t", "取り下げ r", "失敗 登録を保存できませんでした。Mac の画面で番号を出し直してください（保管庫）"]);
  assert.deepEqual(denied.log, ["待つ", "失敗 Mac の画面で断られました"]);
  assert.deepEqual(refused.log, ["失敗 番号が違います"]);
});
