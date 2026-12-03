import assert from "node:assert/strict";
import { test } from "vitest";
import { AI_CREATE_CHAT_TOOL } from "@shared/chat/aiCreateChat";
import { eventSequence, makeChat } from "@shared/chat/testing";
import { anchoredSlotsOf, type AnchoredSlot } from "@/features/childChats/ui";
import { groupEvents } from "@/features/conversation/ui/timelineItems";
import { childCardHostsOf, HEAD_HOST, hostIndexOf } from "./childCardHosts";

/** 2 回のやり取り（発言 → 返答・ツール・サブエージェント・AI が作った子チャット → 作業の終わり）の流れ */
function flow() {
  const ev = eventSequence();
  const events = {
    user1: ev("user", { text: "調べて" }),
    text1: ev("text", { text: "見ます" }),
    read: ev("tool_use", { id: "r1", name: "Read", input: {} }),
    readDone: ev("tool_result", { tool_use_id: "r1", content: "…" }),
    agent: ev("tool_use", { id: "a1", name: "Agent", input: { description: "調査" } }),
    create: ev("tool_use", { id: "c1", name: AI_CREATE_CHAT_TOOL, input: { relation: "child", text: "分けて調べて" } }),
    text2: ev("text", { text: "3 か所あります" }),
    end1: ev("result", { status: "completed" }),
    notice: ev("notice", { message: "お知らせ" }),
    user2: ev("user", { text: "次" }),
    text3: ev("text", { text: "やります" }),
  };
  return { events, items: groupEvents(Object.values(events)) };
}

const slot = (chatId: number, anchor: number | null): AnchoredSlot => ({ anchor, order: chatId, slot: { kind: "chat", chatId } });
const keysOf = (hosts: ReadonlyMap<string, readonly { kind: string }[]>) => Object.fromEntries([...hosts].map(([key, slots]) => [key, slots.map((s) => ("chatId" in s ? s.chatId : s.kind))]));

test("置き場: 自分の発言・サブエージェントのカード・AI が子チャットを作った呼び出しから聞いたチップは、その行の下", () => {
  const { events: e, items } = flow();
  const hosts = childCardHostsOf(items, [slot(1, e.user1.id), slot(2, e.agent.id), slot(3, e.create.id)], { hasEarlier: false });
  assert.deepEqual(keysOf(hosts), { [`e${e.user1.id}`]: [1], [`s${e.agent.id}`]: [2], [`k${e.create.id}`]: [3] });
});

test("置き場: 返答・ツール・作業の終わりから聞いたチップは、返答を割らずに、次の自分の発言の手前の最後の行の下にまとめる（作った順）", () => {
  const { events: e, items } = flow();
  const hosts = childCardHostsOf(items, [slot(4, e.end1.id), slot(2, e.text1.id), slot(3, e.readDone.id), slot(1, e.text2.id)], { hasEarlier: false });
  assert.deepEqual(keysOf(hosts), { [`e${e.notice.id}`]: [1, 2, 3, 4] });
  // 作業中のいちばん新しい返答から聞いたチップは、流れの最後の行の下（書き進むごとに付いていく）
  assert.deepEqual(keysOf(childCardHostsOf(items, [slot(5, e.user2.id + 1)], { hasEarlier: false })), { [`e${e.text3.id}`]: [5] });
});

test("置き場: 聞いた記録が行にないときは手前の行から区切りの下。読んだ範囲より前・聞いた記録なしは、最初から読んでいるときだけ先頭", () => {
  const { events: e, items } = flow();
  // 消えた・出さない記録（text3 より後ろの ID）は、手前の行の区切りの下
  assert.deepEqual(keysOf(childCardHostsOf(items, [slot(1, e.text3.id + 50)], { hasEarlier: false })), { [`e${e.text3.id}`]: [1] });
  const later = items.slice(items.findIndex((i) => i.key === `e${e.user2.id}`));
  assert.deepEqual(keysOf(childCardHostsOf(later, [slot(1, e.text1.id), slot(2, null)], { hasEarlier: true })), {});
  assert.deepEqual(keysOf(childCardHostsOf(items, [slot(2, null)], { hasEarlier: false })), { [HEAD_HOST]: [2] });
  assert.equal(childCardHostsOf(items, [], { hasEarlier: false }).size, 0);
});

test("チップの出る行の番号: 行にならない記録（作業の終わり）でも区切りの下の行を返し、読んだ範囲より前は -1（カードへ移るときに描く行）", () => {
  const { events: e, items } = flow();
  const keyAt = (anchor: number) => items[hostIndexOf(items, anchor)]?.key;
  assert.equal(keyAt(e.end1.id), `e${e.notice.id}`);
  assert.equal(keyAt(e.user1.id), `e${e.user1.id}`);
  assert.equal(hostIndexOf(items.slice(2), e.user1.id), -1);
});

test("チップを集める: 直接の子チャット・ゴミ箱の子・外した子のお知らせ（いまの子・ゴミ箱の子にいるチャットのお知らせは出さない）", () => {
  const ev = eventSequence();
  const moved = ev("child_moved", { chat_id: 7, title: "外した子", anchor_event_id: 3, to_chat_id: null });
  const stale = ev("child_moved", { chat_id: 5, title: "戻った子", anchor_event_id: 1, to_chat_id: null });
  const slots = anchoredSlotsOf([makeChat(5, { parent_chat_id: 1, parent_event_id: 2 })], [{ chat_id: 6, title: "消した子", parent_event_id: 4, trash_id: "t1" }], [ev("user", { text: "x" }), moved, stale]);
  assert.deepEqual(
    slots.map((s) => [s.slot.kind, s.anchor, s.order]),
    [
      ["chat", 2, 5],
      ["trashed", 4, 6],
      ["moved", 3, 7],
    ],
  );
});

test("流れの項目: AI が子チャットを作った呼び出しは、ツールのまとまりに入れず 1 つの項目にする（兄弟・親のないチャットはまとまりのまま）", () => {
  const ev = eventSequence();
  const child = ev("tool_use", { id: "c1", name: AI_CREATE_CHAT_TOOL, input: { relation: "child", text: "a" } });
  const root = ev("tool_use", { id: "c2", name: AI_CREATE_CHAT_TOOL, input: { relation: "root", text: "b" } });
  assert.deepEqual(groupEvents([child, root]).map((i) => i.kind), ["createdChild", "tools"]);
});
