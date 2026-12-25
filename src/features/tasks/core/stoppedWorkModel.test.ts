import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { WorkChain } from "@shared/chat/types";
import { cancelPlanOf, chatsToCancel, chatsToNote, droppedPlanOf, type CancelBy, type FamilyChat, type PlanTask } from "./stoppedWorkModel";

const WORKER_AT = "2026-12-01T10:00:00.000Z";
const task = (state: TaskState, worker: number | null): PlanTask => ({ id: 5, number: 123, state, worker_chat_id: worker, worker_chat_at: worker === null ? null : WORKER_AT });
const USER: CancelBy = { actor: "user" };
const OTHER_AI: CancelBy = { actor: "ai", underWorker: false };
const WORKER_AI: CancelBy = { actor: "ai", underWorker: true };

test("取り消すきっかけ: 青の状態で人が移す・作業を頼まれたチャットが入れ替わる・外の AI が移すと取り消し、人が移したときだけ移した先を添える", () => {
  const base = { taskId: 5, number: 123, worker: 1, workerAt: WORKER_AT };
  const table: [string, PlanTask, PlanTask, CancelBy][] = [
    ["人がメニュー・知らせ・元に戻すなどで青から移す", task("implementing", 1), task("impl_review_waiting", null), USER],
    ["人が青から別の青へ移す（作業を頼まれたチャットは替えない）", task("implementing", 1), task("impl_reviewing", 1), USER],
    ["［続ける］でほかのチャットを選ぶ", task("implementing", 1), task("implementing", 2), USER],
    ["外の AI が青から移す", task("implementing", 1), task("impl_review_waiting", null), OTHER_AI],
    ["外の AI が別の青へ移して入れ替わる", task("implementing", 1), task("impl_reviewing", 3), OTHER_AI],
    ["ほかのチャットの AI の作業の書き込みで入れ替わる", task("implementing", 1), task("implementing", 3), OTHER_AI],
  ];
  assert.deepEqual(
    table.map(([label, before, after, by]) => [label, cancelPlanOf(before, after, by)]),
    [
      [table[0][0], { ...base, note: "impl_review_waiting", except: null }],
      [table[1][0], { ...base, note: "impl_reviewing", except: null }],
      [table[2][0], { ...base, note: null, except: 2 }],
      [table[3][0], { ...base, note: null, except: null }],
      [table[4][0], { ...base, note: null, except: 3 }],
      [table[5][0], { ...base, note: null, except: 3 }],
    ],
  );
});

test("予約して頼んだとき: 予約したあとに始まった、このタスクの印のない作業は残す。印のあるもの・予約する前に始まったもの・時刻が同じものは取り消す", () => {
  const reservedAt = "2026-12-01T11:00:00.000Z";
  const chainAt = (id: string, started_at: string): WorkChain => ({ id, started_at });
  const cancelled = (chain: WorkChain | null, marked: string[] = []) =>
    chatsToCancel([{ id: 1, parentId: null, stopped: { chain }, creatorChain: null }], { workerAt: WORKER_AT, reservedAt, except: 2 }, new Set(marked)).length === 1;
  const later = chainAt("later", "2026-12-01T12:00:00.000Z");
  assert.deepEqual([cancelled(later), cancelled(later, ["later"]), cancelled(chainAt("before", "2026-12-01T10:30:00.000Z")), cancelled(chainAt("same", reservedAt)), cancelled(null)], [false, true, true, true, true]);
});

test("取り消すきっかけ: 人の番の状態から・作業を頼まれたチャットがない・同じチャットの［続ける］・作業を頼まれたチャットとその子孫の AI の移し・空になっただけでは取り消さない", () => {
  const table: [string, PlanTask, PlanTask, CancelBy][] = [
    ["人の番の状態のボタンで頼んで青へ移す", task("impl_waiting", null), task("impl_step_writing", 2), USER],
    ["人の番の状態から人が移す", task("impl_review_waiting", 1), task("done", null), USER],
    ["AI が人の番の状態から青へ移す", task("impl_review_fixed", null), task("impl_reviewing", 3), OTHER_AI],
    ["作業を頼まれたチャットがない青の状態から人が移す", task("implementing", null), task("impl_review_waiting", null), USER],
    ["同じチャットの［続ける］", task("implementing", 1), task("implementing", 1), USER],
    ["作業を頼まれたチャットの AI が青から人の番へ移す", task("implementing", 1), task("impl_review_waiting", null), WORKER_AI],
    ["作業を頼まれたチャットの子孫の AI が別の青へ移す", task("impl_step_writing", 1), task("implementing", 1), WORKER_AI],
    ["送信待ちからいまの依頼を消して空になる", task("implementing", 1), task("implementing", null), USER],
  ];
  assert.deepEqual(
    table.map(([label, before, after, by]) => [label, cancelPlanOf(before, after, by)]),
    table.map(([label]) => [label, null]),
  );
});

const chain = (id: string, startedAt: string): WorkChain => ({ id, started_at: startedAt });
const BEFORE = "2026-12-01T09:00:00.000Z";
const AFTER = "2026-12-01T11:00:00.000Z";
const member = (id: number, parentId: number | null, stopped: WorkChain | null | undefined, creatorChain: WorkChain | null = null): FamilyChat => ({
  id,
  parentId,
  stopped: stopped === undefined ? null : { chain: stopped },
  creatorChain,
});
const plan = { workerAt: WORKER_AT, except: null };

test("取り消すチャット: 頼まれる前に始まり印のない一続きの作業だけを残し（子孫も同じ）、頼まれたあと・印のある・分からない・同じ時刻のものは取り消す", () => {
  const family = [
    member(1, 100, chain("w-before", BEFORE)),
    member(2, 1, chain("c-after", AFTER)),
    member(3, 1, chain("c-marked", BEFORE)),
    member(4, 1, chain("c-before", BEFORE)),
    member(5, 1, null),
    member(6, 1, chain("c-same", WORKER_AT)),
    member(7, 1, undefined),
  ];
  assert.deepEqual(chatsToCancel(family, plan, new Set(["c-marked"])), [2, 3, 5, 6]);
  // 作業を頼まれたチャットの作業も、印があれば取り消す
  assert.deepEqual(chatsToCancel(family, plan, new Set(["c-marked", "w-before"])), [1, 2, 3, 5, 6]);
  // 新しく作業を頼まれたチャットは取り消さない
  assert.deepEqual(chatsToCancel(family, { ...plan, except: 2 }, new Set(["c-marked"])), [3, 5, 6]);
  // 作業を頼まれたチャットになった時刻が分からなければ、どれも取り消す
  assert.deepEqual(chatsToCancel(family, { ...plan, workerAt: null }, new Set()), [1, 2, 3, 4, 5, 6]);
});

test("取り消すチャット: AI が取り消す側の一続きの作業で作った子チャットと、その下に AI が作った孫は、始まった時によらず取り消す（人が作った孫は自分の作業で見る）", () => {
  const marked = new Set(["w-marked"]);
  const family = [
    // 作業を頼まれたチャット（頼まれる前に始まった、印のある一続きの作業で子を作った。いまは止まっていない）
    member(1, 100, undefined),
    // 取り消す側（印のある一続きの作業）で AI が作った子: 頼まれる前に始めた自分の作業も取り消す
    member(2, 1, chain("d-before", BEFORE), chain("w-marked", BEFORE)),
    // その子の AI が、頼まれる前に始めた印のない一続きの作業で作った孫: 作ったほうのチャットが取り消す側なので取り消す
    member(3, 2, chain("g-before", BEFORE), chain("d-before", BEFORE)),
    // その子の下に人が作った孫: 自分の作業で見る（頼まれる前で印がないので残す）
    member(4, 2, chain("h-before", BEFORE)),
    // 残す側（頼まれる前に始まった印のない一続きの作業）で AI が作った子: 自分の作業で見る
    member(5, 1, chain("e-before", BEFORE), chain("w-other", BEFORE)),
    member(6, 1, chain("f-after", AFTER), chain("w-other", BEFORE)),
  ];
  assert.deepEqual(chatsToCancel(family, plan, marked), [2, 3, 6]);
  // 作ったほうの一続きの作業に印がなければ、作られた子も自分の作業で見る
  assert.deepEqual(chatsToCancel(family, plan, new Set()), [6]);
});

test("移した知らせを添えるチャット: 取り消したチャットと、前の作業を頼まれたチャット（作業を終えて止まっていても）。その最後の作業が頼まれる前のほかの作業なら添えない", () => {
  const notePlan = { worker: 1, workerAt: WORKER_AT };
  assert.deepEqual(chatsToNote([3, 2], notePlan, chain("w-after", AFTER), new Set()), [1, 2, 3]);
  assert.deepEqual(chatsToNote([1, 2], notePlan, chain("w-after", AFTER), new Set()), [1, 2]);
  // 最後の一続きの作業が分からなくても添える
  assert.deepEqual(chatsToNote([], notePlan, null, new Set()), [1]);
  // 頼まれる前に始まった印のない作業なら添えない（印があれば添える）
  assert.deepEqual(chatsToNote([2], notePlan, chain("w-before", BEFORE), new Set()), [2]);
  assert.deepEqual(chatsToNote([2], notePlan, chain("w-before", BEFORE), new Set(["w-before"])), [1, 2]);
});

test("送らずに外れた予約の取り消し: いまの担当の止まった作業は残し、前の担当へ頼み直していれば何も取り消さない。移した知らせは添えない", () => {
  const plan = { taskId: 5, number: 123, worker: 1, workerAt: WORKER_AT, note: "implementing" as const, except: 2 };
  assert.equal(droppedPlanOf(plan, { worker_chat_id: 1 }), null);
  const dropped = droppedPlanOf(plan, { worker_chat_id: 3 });
  assert.deepEqual([dropped?.note, dropped?.keep], [null, 3]);
  assert.deepEqual([droppedPlanOf(plan, { worker_chat_id: null })?.keep, droppedPlanOf(plan, undefined)?.keep], [null, null]);
  const stopped = (id: number): FamilyChat => ({ id, parentId: id === 1 ? null : 1, stopped: { chain: null }, creatorChain: null });
  assert.deepEqual(dropped && chatsToCancel([1, 2, 3, 4].map(stopped), dropped, new Set()), [1, 4]);
});
