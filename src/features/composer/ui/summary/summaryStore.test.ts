import assert from "node:assert/strict";
import { test } from "vitest";
import type { ArrivalAction } from "@shared/composer/draftSummaryFlow";
import { createSummaryStore, SUMMARY_STORE_LIMIT, type SummaryRequest } from "./summaryStore";

const request = (text = "直して"): SummaryRequest => ({ source: { start: 0, text }, pick: null, instruction: null });

test("要約の店: 受け手がいなければ案にし、古い頼みの答えは捨てる", () => {
  const store = createSummaryStore();
  const first = store.start("a", request("前"));
  const second = store.start("a", request("後"));
  store.arrive(first, "前の答え");
  assert.equal(store.cell.get().get("a")?.phase, "waiting");
  store.arrive(second, "後の答え");
  assert.deepEqual(store.cell.get().get("a"), { phase: "ready", seq: second, request: request("後"), summary: "後の答え", edited: null, changed: false });
  // 案になったあとの同じ頼みの答え・失敗は捨てる
  store.fail(second, "落ちた");
  assert.equal(store.cell.get().get("a")?.phase, "ready");
});

test("要約の店: 受け手が届いた時に 1 回だけ決め、apply なら消す・変わっていたら changed を添える", () => {
  const store = createSummaryStore();
  const calls: string[] = [];
  let action: ArrivalAction = "apply";
  const off = store.receive("a", (_req, summary) => (calls.push(summary), action));
  store.arrive(store.start("a", request()), "1");
  assert.equal(store.cell.get().has("a"), false);
  action = "propose_changed";
  store.arrive(store.start("a", request()), "2");
  const ready = store.cell.get().get("a");
  assert.equal(ready?.phase === "ready" && ready.changed, true);
  // 案になったら、受け手が替わっても決め直さない
  off();
  store.receive("a", () => "apply");
  assert.deepEqual(calls, ["1", "2"]);
  assert.equal(store.cell.get().get("a")?.phase, "ready");
});

test("要約の店: wait の答えは決め直すまで待ち、受け手がいなくなったら案にする", () => {
  const store = createSummaryStore();
  let action: ArrivalAction = "wait";
  const off = store.receive("a", () => action);
  store.arrive(store.start("a", request()), "答え");
  assert.equal(store.cell.get().get("a")?.phase, "arrived");
  action = "apply";
  store.settle("a");
  assert.equal(store.cell.get().has("a"), false);

  action = "wait";
  store.arrive(store.start("a", request()), "答え");
  off();
  assert.equal(store.cell.get().get("a")?.phase, "ready");
});

test("要約の店: 書きかけを消したら消し、移したら移す（待つ間に移っても答えは移った先に届く）", () => {
  const store = createSummaryStore();
  const seq = store.start("newChat:a", request());
  store.apply({ moved: ["newChat:a", "newChat:b"] });
  store.arrive(seq, "答え");
  assert.equal(store.cell.get().has("newChat:a"), false);
  assert.equal(store.cell.get().get("newChat:b")?.phase, "ready");
  store.apply({ gone: "newChat:b" });
  assert.equal(store.cell.get().size, 0);
});

test("要約の店: 案の欄で直した文と、置き換える時に変わっていた印を持つ", () => {
  const store = createSummaryStore();
  store.arrive(store.start("a", request()), "答え");
  store.edit("a", "直した答え");
  store.markChanged("a");
  const entry = store.cell.get().get("a");
  assert.equal(entry?.phase === "ready" && `${entry.edited}|${entry.changed}`, "直した答え|true");
});

test("要約の店: 上限を超えたら古い欄から消す（頼み直した欄は新しい側に並ぶ）", () => {
  const store = createSummaryStore();
  for (let i = 0; i < SUMMARY_STORE_LIMIT; i++) store.start(`d${i}`, request());
  store.start("d0", request());
  store.start("new", request());
  assert.equal(store.cell.get().size, SUMMARY_STORE_LIMIT);
  assert.equal(store.cell.get().has("d1"), false);
  assert.equal(store.cell.get().has("d0"), true);
});
