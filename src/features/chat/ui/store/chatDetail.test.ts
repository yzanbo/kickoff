import assert from "node:assert/strict";
import { test } from "vitest";
import type { Approval } from "@shared/chat/approvalTypes";
import type { ChatEvent } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { ChatDetail } from "@shared/chat/detail";
import type { BusEvent } from "@shared/foundation/contract";
import { busEvent } from "@shared/foundation/testing/data";
import { makeChat, makeChatLive, makeEvent } from "@shared/chat/testing";
import { chatAfter, detailFromIncrement, detailFromSnapshot, EMPTY_DETAIL, reduceChatDetail, type ChatDetailState } from "./chatDetail";
import { EMPTY_RANGE, type LogRange } from "./chatLog";

const chat = (id: number, status: Chat["status"] = "running") => makeChat(id, { status });
const ev = (id: number, chatId = 1) => makeEvent(id, "text", { text: `#${id}` }, { chat_id: chatId });
const approval = (id: string, chatId = 1) => ({ id, chat_id: chatId }) as Approval;
const live = (paused: boolean) => makeChatLive({ queue: { ...makeChatLive().queue, paused } });
const ids = (s: ChatDetailState) => s.events.map((e) => e.id);
const added = (event: ChatEvent) => busEvent("chat_event", { project_id: 1, event });
const loaded: ChatDetailState = { events: [ev(1), ev(2)], range: EMPTY_RANGE, live: EMPTY_DETAIL.live };
const run = (state: ChatDetailState, ...events: BusEvent[]) => events.reduce((s, e) => reduceChatDetail(s, e, 1), state);

test("reduceChatDetail: 記録を足す（同じ ID は重ねない）。巻き戻しはその発言から後ろを消す", () => {
  assert.deepEqual(ids(run(loaded, added(ev(3)))), [1, 2, 3]);
  // 同じ記録が 2 回届いても 1 つ
  assert.equal(run(loaded, added(ev(2))), loaded);
  assert.deepEqual(ids(run(loaded, added(ev(3)), added(ev(3)))), [1, 2, 3]);
  assert.deepEqual(ids(run(loaded, { type: "chat_events_deleted", project_id: 1, chat_id: 1, from_event_id: 2 })), [1]);
});

test("reduceChatDetail: ほかのチャットの知らせでは変えない", () => {
  assert.equal(run(loaded, added(ev(9, 2))), loaded);
  assert.equal(run(loaded, { type: "chat", chat: chat(2) }), loaded);
  assert.equal(run(loaded, { type: "approval", approval: approval("x", 2) }), loaded);
  assert.equal(run(loaded, { type: "chat_live", project_id: 1, chat_id: 2, live: live(true) }), loaded);
});

test("reduceChatDetail: 作業中の様子は置き換える。チャット自身・回答待ちは持たない（回答待ちの店が正）", () => {
  assert.equal(run(loaded, { type: "chat", chat: chat(1, "completed") }), loaded);
  assert.equal(run(loaded, { type: "chat_live", project_id: 1, chat_id: 1, live: live(true) }).live.queue.paused, true);
  assert.equal(run(loaded, { type: "approval", approval: approval("a") }, { type: "approval_resolved", id: "a", chat_id: 1 }), loaded);
});

test("detailFromSnapshot: 読み込みの最中に届いた知らせを当て直す（サーバーが中身を作る前のものは重ならず、あとのものは足される）", () => {
  const snapshot: ChatDetail = { chat: chat(1), events: [ev(1), ev(2), ev(3)], approvals: [approval("a")], live: live(false), has_earlier: false, after_missing: false, streaming_text: null, streaming_length: 0 };
  // 3 は中身にもう入っている。4 と止めた様子は、中身を作ったあとに届いた
  const missed: BusEvent[] = [added(ev(3)), added(ev(4)), { type: "chat_live", project_id: 1, chat_id: 1, live: live(true) }];
  const next = detailFromSnapshot(snapshot, missed, 1);
  assert.deepEqual(ids(next), [1, 2, 3, 4]);
  assert.equal(next.live.queue.paused, true);
});

test("detailFromSnapshot: 中身を作ったあとに巻き戻して送り直した記録も、順に当て直せば残る", () => {
  // 巻き戻し（2 から後ろを消す）のあとに送った発言 5 は、中身にも、届いた知らせにもある
  const snapshot: ChatDetail = { chat: chat(1), events: [ev(1), ev(5)], approvals: [], live: live(false), has_earlier: false, after_missing: false, streaming_text: null, streaming_length: 0 };
  const missed: BusEvent[] = [{ type: "chat_events_deleted", project_id: 1, chat_id: 1, from_event_id: 2 }, added(ev(5))];
  assert.deepEqual(ids(detailFromSnapshot(snapshot, missed, 1)), [1, 5]);
});

test("detailFromSnapshot: 取り直しで作業中の様子が変わっていなければ、前のものを使う（記録をたどる計算をやり直さない）", () => {
  const prev: ChatDetailState = { ...loaded, live: live(true) };
  const next = detailFromSnapshot({ chat: chat(1), events: loaded.events, approvals: [], live: live(true), has_earlier: false, after_missing: false, streaming_text: null, streaming_length: 0 }, [], 1, prev);
  assert.equal(next.live.queue, prev.live.queue);
});

test("detailFromIncrement: つなぎ直したときに after で読んだ分を、持っている記録の後ろに足す（重ねない）。様子は読んだもの", () => {
  const prev: ChatDetailState = { ...loaded, events: [ev(1), ev(2)] };
  const snapshot: ChatDetail = { chat: chat(1, "completed"), events: [ev(2), ev(3), ev(4)], approvals: [approval("b")], live: live(true), has_earlier: false, after_missing: false, streaming_text: null, streaming_length: 0 };
  const next = detailFromIncrement(snapshot, [added(ev(5))], 1, prev);
  assert.deepEqual(ids(next), [1, 2, 3, 4, 5]);
  assert.equal(next.live.queue.paused, true);
});

test("chatAfter: 詳細の応答のチャットに、読み込みの最中に届いたそのチャットの知らせを当て直す（ほかのチャットは見ない）", () => {
  const missed: BusEvent[] = [{ type: "chat", chat: chat(1, "completed") }, { type: "chat", chat: chat(2, "failed") }];
  assert.equal(chatAfter(chat(1), missed, 1).status, "completed");
  assert.equal(chatAfter(chat(1), [], 1).status, "running");
});

test("reduceChatDetail: 同じ ID でも data が変わっていれば差し替え（parent 事後確定）、同じ中身なら状態を変えない", () => {
  const vTail = makeEvent(3, "visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "説明" });
  const vIndex = makeEvent(1, "visual", { action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", lead: "索引" });
  const vFocus = makeEvent(2, "visual", { action: "show", visual_id: "v-33333333", kind: "svg", code: "<svg/>", lead: "途中" });
  const range: LogRange = {
    ...EMPTY_RANGE,
    tailStart: 3,
    index: [vIndex],
    focus: { events: [vFocus], hasEarlier: false },
    scopes: [vIndex],
  };
  const base: ChatDetailState = { events: [vTail], range, live: EMPTY_DETAIL.live };

  // 同一 data の再配信は無視して参照を保つ
  assert.equal(run(base, added(makeEvent(3, "visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "説明" }))), base);

  // parent が後から付いた場合は同 ID を差し替える
  const tailWithParent = makeEvent(3, "visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "説明", parent: "agent-1" });
  const afterTail = run(base, added(tailWithParent));
  assert.deepEqual(ids(afterTail), [3]);
  assert.equal(afterTail.events[0].type === "visual" && afterTail.events[0].data.parent, "agent-1");

  // range 側（index・scopes・focus）にある同 ID の更新でも末尾に重複追加せず range 側を更新する
  const idxWithParent = makeEvent(1, "visual", { action: "show", visual_id: "v-22222222", kind: "svg", code: "<svg/>", lead: "索引", parent: "agent-2" });
  const afterIndex = run(afterTail, added(idxWithParent));
  assert.deepEqual(ids(afterIndex), [3]);
  assert.equal(afterIndex.range.index[0].type === "visual" && afterIndex.range.index[0].data.parent, "agent-2");
  assert.equal(afterIndex.range.scopes[0].type === "visual" && afterIndex.range.scopes[0].data.parent, "agent-2");

  const focusWithParent = makeEvent(2, "visual", { action: "show", visual_id: "v-33333333", kind: "svg", code: "<svg/>", lead: "途中", parent: "agent-3" });
  const afterFocus = run(afterIndex, added(focusWithParent));
  assert.deepEqual(ids(afterFocus), [3]);
  assert.equal(afterFocus.range.focus?.events[0].type === "visual" && afterFocus.range.focus.events[0].data.parent, "agent-3");
});

test("detailFromIncrement: 再接続の ?after= で既存 ID の parent 更新が返ったとき tail と range を差し替えつつ、未変更なら参照を保つ", () => {
  const vTail = makeEvent(10, "visual", { action: "show", visual_id: "v-tail1111", kind: "svg", code: "<svg/>", lead: "末尾" });
  const vFocus = makeEvent(5, "visual", { action: "show", visual_id: "v-focus111", kind: "svg", code: "<svg/>", lead: "途中" });
  const baseRange: LogRange = {
    ...EMPTY_RANGE,
    tailStart: 10,
    index: [vFocus],
    focus: { events: [vFocus], hasEarlier: false },
    scopes: [vFocus],
  };
  const prev: ChatDetailState = { events: [vTail], range: baseRange, live: live(true) };

  const unchanged = detailFromIncrement(
    { chat: chat(1), events: [vTail], approvals: [], live: live(true), has_earlier: false, after_missing: false, streaming_text: null, streaming_length: 0 },
    [],
    1,
    prev,
  );
  assert.equal(unchanged.events, prev.events);
  assert.equal(unchanged.range, prev.range);

  const reparentedTail = makeEvent(10, "visual", { action: "show", visual_id: "v-tail1111", kind: "svg", code: "<svg/>", lead: "末尾", parent: "agent-1" });
  const reparentedFocus = makeEvent(5, "visual", { action: "show", visual_id: "v-focus111", kind: "svg", code: "<svg/>", lead: "途中", parent: "agent-2" });
  const next = detailFromIncrement(
    {
      chat: chat(1),
      events: [reparentedTail, ev(11)],
      approvals: [],
      live: live(true),
      has_earlier: false,
      after_missing: false,
      streaming_text: null,
      streaming_length: 0,
    },
    [added(reparentedFocus)],
    1,
    prev,
  );
  assert.deepEqual(ids(next), [10, 11]);
  assert.equal(next.events[0].type === "visual" && next.events[0].data.parent, "agent-1");
  assert.equal(next.range.focus?.events[0].type === "visual" && next.range.focus.events[0].data.parent, "agent-2");
  assert.equal(next.range.scopes[0].type === "visual" && next.range.scopes[0].data.parent, "agent-2");
});
