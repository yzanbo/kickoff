import assert from "node:assert/strict";
import { test } from "vitest";
import type { TodoStatus } from "@shared/ai/todoStatus";
import type { ChatEvent, TodoResolution } from "@shared/chat/chatEvent";
import { eventSequence } from "@shared/chat/testing";
import { collectTodoList, todoSignature, todoVisibility } from "./todoList";

type ItemSpec = { id?: string | null; content: string; status: TodoStatus; description?: string };

const snap = (e: ReturnType<typeof eventSequence>, sid: string, items: ItemSpec[]) =>
  e("todo_snapshot", {
    session_id: sid,
    items: items.map((i) => ({ id: i.id ?? null, content: i.content, status: i.status, ...(i.description ? { description: i.description } : {}) })),
  });

const res = (e: ReturnType<typeof eventSequence>, sid: string | null, itemId: string | null, content: string, resolution: TodoResolution) =>
  e("todo_resolution", { session_id: sid, item_id: itemId, content, resolution });

test("できなかった項目: 次の一覧が来るまでいまの作業を一覧ごと残し、2 回の作業を経ても stale にしない", () => {
  const e = eventSequence();
  const u1 = e("user", { text: "1", message_uuid: "u1" });
  const events: ChatEvent[] = [
    u1,
    e("init", { session_id: "ag-1" }),
    snap(e, "ag-1", [{ content: "準備", status: "completed" }, { content: "確認", status: "pending" }, { content: "ビルド", status: "failed" }]),
    e("result", { status: "completed" }),
  ];
  // 同じ会話を 3 回続けても、新しい一覧が来ない限り完了を履歴へ移さず未完了も stale にしない
  for (let i = 2; i <= 4; i++) {
    events.push(e("user", { text: `${i}`, message_uuid: `u${i}` }), e("init", { session_id: "ag-1" }), e("result", { status: "completed" }));
  }
  const held = collectTodoList(events);
  assert.deepEqual(held.items.map((t) => [t.content, t.status]), [["準備", "completed"], ["確認", "pending"], ["ビルド", "failed"]]);
  assert.deepEqual(held.stale, []);
  assert.deepEqual(held.carriedFailed, []);
  assert.equal(todoVisibility(held, ""), "full");

  // 次の回の最初の一覧を書いたときに初めて解け、一覧から消えた failed は持ち越しに移る
  events.push(e("user", { text: "5", message_uuid: "u5" }), e("init", { session_id: "ag-1" }), snap(e, "ag-1", [{ content: "別タスク", status: "in_progress" }]), e("result", { status: "completed" }));
  const next = collectTodoList(events);
  assert.deepEqual(next.items.map((t) => [t.content, t.status]), [["別タスク", "in_progress"]]);
  assert.deepEqual(next.carriedFailed.map((t) => t.content), ["ビルド"]);
  assert.deepEqual(next.history.map((g) => [g.promptId, g.items.map((t) => t.content)]), [[u1.id, ["準備"]]]);

  // 別の AI に切り替えても・コンテキストを消去しても持ち越しは残る
  events.push(e("provider_switched", { from: "gemini", to: "codex" }), e("user", { text: "6", message_uuid: "u6" }), e("init", { session_id: "cx-1" }), snap(e, "cx-1", [{ content: "別の作業", status: "completed" }]), e("result", { status: "completed" }));
  events.push(e("context_cleared", {}), e("user", { text: "7", message_uuid: "u7" }));
  const carriedOnly = collectTodoList(events);
  assert.deepEqual(carriedOnly.items, []);
  assert.deepEqual(carriedOnly.carriedFailed.map((t) => t.content), ["ビルド"]);
  assert.equal(todoVisibility(carriedOnly, ""), "carried");
});

test("できなかった項目: 2 か所に出さず、新しい AI が同じ文で完了・取りやめにすれば持ち越しを消す", () => {
  const e = eventSequence();
  const base = [
    e("user", { text: "1", message_uuid: "u1" }),
    e("init", { session_id: "cp-1" }),
    snap(e, "cp-1", [{ id: "1", content: "テストを通す", status: "failed" }]),
    e("result", { status: "completed" }),
    e("provider_switched", { from: "copilot", to: "cursor" }),
    e("user", { text: "2", message_uuid: "u2" }),
    e("init", { session_id: "cr-1" }),
    snap(e, "cr-1", [{ id: "a", content: "テストを通す", status: "failed" }]),
  ];
  // 最新の一覧に入っている間は carriedFailed に重複させない
  const dupCheck = collectTodoList(base);
  assert.deepEqual(dupCheck.items.map((t) => t.content), ["テストを通す"]);
  assert.deepEqual(dupCheck.carriedFailed, []);

  // 新しい AI が同じ文を完了にした
  const resolved = collectTodoList([...base, snap(e, "cr-1", [{ id: "a", content: "テストを通す", status: "completed" }])]);
  assert.deepEqual(resolved.carriedFailed, []);
  assert.equal(todoVisibility(resolved, ""), "done");

  // 取りやめでも消える
  const cancelled = collectTodoList([...base, snap(e, "cr-1", [{ id: "a", content: "テストを通す", status: "cancelled" }])]);
  assert.deepEqual(cancelled.carriedFailed, []);
});

test("todo_resolution（done）: その場で完了し同じ会話の再送は保つが別会話の再発は新しく出す。次の指示で履歴へ移る", () => {
  const e = eventSequence();
  const u1 = e("user", { text: "1", message_uuid: "u1" });
  const events: ChatEvent[] = [
    u1,
    e("init", { session_id: "ag-1" }),
    snap(e, "ag-1", [{ content: "A", status: "completed" }, { content: "B", status: "failed" }]),
    e("result", { status: "completed" }),
  ];
  const beforeManualLen = events.length;

  events.push(res(e, "ag-1", null, "B", "done"));
  const afterDone = collectTodoList(events);
  assert.deepEqual(afterDone.items.map((t) => [t.content, t.status, t.manual]), [["A", "completed", undefined], ["B", "completed", "done"]]);
  assert.equal(todoVisibility(afterDone, ""), "done");

  // 同じ回・同じ会話のまま B を failed で再送しても手の完了を保つ
  const sameTurnResent = collectTodoList([...events, snap(e, "ag-1", [{ content: "B", status: "failed" }, { content: "C", status: "in_progress" }])]);
  assert.deepEqual(sameTurnResent.items.map((t) => [t.content, t.status, t.manual]), [["B", "completed", "done"], ["C", "in_progress", undefined]]);

  // 次の指示で同じ会話が B を failed のまま再送したときは、前の回で完了済みとして履歴へ移り、⚠ に戻さない
  events.push(e("user", { text: "2", message_uuid: "u2" }), e("init", { session_id: "ag-1" }), snap(e, "ag-1", [{ content: "B", status: "failed" }, { content: "C", status: "in_progress" }]), e("result", { status: "completed" }));
  const resent = collectTodoList(events);
  assert.deepEqual(resent.items.map((t) => [t.content, t.status, t.manual]), [["C", "in_progress", undefined]]);
  assert.equal(resent.history.some((g) => g.items.some((t) => t.content === "B" && t.status === "completed" && t.manual === "done")), true);
  assert.deepEqual(resent.carriedFailed, []);

  // AI が別の状態（in_progress 等）に明確に変えたら AI の状態に戻る
  const changedByAi = collectTodoList([...events, e("user", { text: "3", message_uuid: "u3" }), e("init", { session_id: "ag-1" }), snap(e, "ag-1", [{ content: "B", status: "in_progress" }])]);
  assert.deepEqual(changedByAi.items.map((t) => [t.content, t.status, t.manual]), [["B", "in_progress", undefined]]);

  // 別の会話（context_cleared 等）で同じ文が改めて failed で出たら、新しく ⚠ を出す
  const freshFail = collectTodoList([...events, e("context_cleared", {}), e("user", { text: "4", message_uuid: "u4" }), e("init", { session_id: "ag-2" }), snap(e, "ag-2", [{ content: "B", status: "failed" }])]);
  assert.deepEqual(freshFail.items.map((t) => [t.content, t.status, t.manual]), [["B", "failed", undefined]]);

  // 巻き戻し: 手の印より前に戻れば B が ⚠ に戻り、できた回より前に戻れば消える
  assert.equal(collectTodoList(events.slice(0, beforeManualLen)).items[1].status, "failed");
  assert.deepEqual(collectTodoList(events.slice(0, 2)).items, []);
});

test("todo_resolution（hidden / reverted）: 隠すと履歴に ⚠ 付きで残り、戻すと持ち越し・その場に戻る", () => {
  const e = eventSequence();
  const u1 = e("user", { text: "1", message_uuid: "u1" });
  const events: ChatEvent[] = [
    u1,
    e("init", { session_id: "ag-1" }),
    snap(e, "ag-1", [{ content: "A", status: "completed" }, { content: "B", status: "failed" }]),
    e("result", { status: "completed" }),
  ];
  const beforeHide = collectTodoList(events);
  const sigWithoutFailed = todoSignature(beforeHide.items.filter((t) => t.status !== "failed"));
  events.push(res(e, "ag-1", null, "B", "hidden"));
  const hiddenList = collectTodoList(events);
  assert.deepEqual(hiddenList.items.map((t) => t.content), ["A"]);
  assert.deepEqual(hiddenList.carriedFailed, []);
  assert.equal(todoVisibility(hiddenList, sigWithoutFailed), "hidden");
  assert.deepEqual(hiddenList.history.map((g) => [g.promptId, g.items.map((t) => [t.content, t.status, t.manual])]), [[u1.id, [["B", "failed", "hidden"]]]]);

  // 同じ作業のまま戻せばいまの作業に戻る
  const revertedInPlace = collectTodoList([...events, res(e, "ag-1", null, "B", "reverted")]);
  assert.deepEqual(revertedInPlace.items.map((t) => [t.content, t.status, t.manual]), [["A", "completed", undefined], ["B", "failed", undefined]]);

  // 次の作業へ移ってから戻せば、持ち越しに戻る（ピルは carried で復活する）
  const nextTurnEvents = [
    ...events,
    e("user", { text: "2", message_uuid: "u2" }),
    e("init", { session_id: "ag-1" }),
    snap(e, "ag-1", [{ content: "C", status: "completed" }]),
    e("result", { status: "completed" }),
    e("user", { text: "3", message_uuid: "u3" }),
    res(e, "ag-1", null, "B", "reverted"),
  ];
  const revertedCarried = collectTodoList(nextTurnEvents);
  assert.deepEqual(revertedCarried.items, []);
  assert.deepEqual(revertedCarried.carriedFailed.map((t) => t.content), ["B"]);
  assert.equal(todoVisibility(revertedCarried, ""), "carried");

  // 持ち越しをできたにして、再度戻す
  const doneCarried = collectTodoList([...nextTurnEvents, res(e, "ag-1", null, "B", "done")]);
  assert.deepEqual(doneCarried.carriedFailed, []);
  assert.equal(doneCarried.history[0].items.some((t) => t.content === "B" && t.manual === "done"), true);
  const revertedAgain = collectTodoList([...nextTurnEvents, res(e, "ag-1", null, "B", "done"), res(e, "ag-1", null, "B", "reverted")]);
  assert.deepEqual(revertedAgain.carriedFailed.map((t) => t.content), ["B"]);
});

test("別の AI で完了・取りやめまたは手動解決したあと、消去や元の AI へ戻しても古い failed が復活しない", () => {
  const buildFlow = (resolveInS2: "completed" | "cancelled") => {
    const e = eventSequence();
    const events: ChatEvent[] = [
      e("user", { text: "1", message_uuid: "u1" }),
      e("init", { session_id: "s1" }),
      snap(e, "s1", [{ id: "1", content: "テストを通す", status: "failed" }]),
      e("result", { status: "completed" }),
      e("provider_switched", { from: "copilot", to: "cursor" }),
      e("user", { text: "2", message_uuid: "u2" }),
      e("init", { session_id: "s2" }),
      snap(e, "s2", [{ id: "a", content: "テストを通す", status: resolveInS2 }]),
      e("result", { status: "completed" }),
    ];
    return { e, events };
  };

  for (const status of ["completed", "cancelled"] as const) {
    const { e, events } = buildFlow(status);
    // context_cleared 後も復活しない
    const cleared = collectTodoList([...events, e("context_cleared", {}), e("user", { text: "3", message_uuid: "u3" })]);
    assert.deepEqual(cleared.carriedFailed, []);
    // 元 AI（s1）に戻して別一覧を書いても復活しない
    const backAndReplace = collectTodoList([
      ...events,
      e("provider_switched", { from: "cursor", to: "copilot" }),
      e("user", { text: "3", message_uuid: "u3" }),
      e("init", { session_id: "s1" }),
      snap(e, "s1", [{ id: "2", content: "別作業", status: "in_progress" }]),
    ]);
    assert.deepEqual(backAndReplace.carriedFailed, []);
    // 元 AI（s1）に戻してからすぐ第 3 の AI へ切り替えても復活しない
    const backAndSwitchAgain = collectTodoList([
      ...events,
      e("provider_switched", { from: "cursor", to: "copilot" }),
      e("user", { text: "3", message_uuid: "u3" }),
      e("init", { session_id: "s1" }),
      e("provider_switched", { from: "copilot", to: "codex" }),
      e("user", { text: "4", message_uuid: "u4" }),
      e("init", { session_id: "s3" }),
    ]);
    assert.deepEqual(backAndSwitchAgain.carriedFailed, []);
  }

  // 別 AI（s2）でも同じ failed が出て s2 側で手動解決（done / hidden）したあとも s1 側から復活せず、reverted でも 1 件だけ戻る
  for (const resolution of ["done", "hidden"] as const) {
    const e = eventSequence();
    const events: ChatEvent[] = [
      e("user", { text: "1", message_uuid: "u1" }),
      e("init", { session_id: "s1" }),
      snap(e, "s1", [{ id: "1", content: "テストを通す", status: "failed" }]),
      e("result", { status: "completed" }),
      e("provider_switched", { from: "copilot", to: "cursor" }),
      e("user", { text: "2", message_uuid: "u2" }),
      e("init", { session_id: "s2" }),
      snap(e, "s2", [{ id: "a", content: "テストを通す", status: "failed" }]),
      e("result", { status: "completed" }),
      res(e, "s2", "a", "テストを通す", resolution),
    ];
    const afterClear = collectTodoList([...events, e("context_cleared", {}), e("user", { text: "3", message_uuid: "u3" })]);
    assert.deepEqual(afterClear.carriedFailed, []);
    const afterBack = collectTodoList([
      ...events,
      e("provider_switched", { from: "cursor", to: "copilot" }),
      e("user", { text: "3", message_uuid: "u3" }),
      e("init", { session_id: "s1" }),
      snap(e, "s1", [{ id: "2", content: "別作業", status: "pending" }]),
    ]);
    assert.deepEqual(afterBack.carriedFailed, []);
    const afterRevert = collectTodoList([...events, e("context_cleared", {}), res(e, "s2", "a", "テストを通す", "reverted")]);
    assert.deepEqual(afterRevert.carriedFailed.map((t) => t.content), ["テストを通す"]);
  }
});
