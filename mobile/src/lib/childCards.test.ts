import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask, makeEvent } from "@shared/chat/testing";
import { applyChildCard, childCardView, withChildCards } from "./childCards";
import { timelineOf } from "./timeline";

const items = () =>
  timelineOf([
    makeEvent(1, "user", { text: "調べて" }),
    makeEvent(2, "text", { text: "見ます" }),
    makeEvent(3, "result", { status: "completed" }),
    makeEvent(4, "user", { text: "次" }),
    makeEvent(5, "text", { text: "やります" }),
  ]);
const kinds = (list: ReturnType<typeof withChildCards>) => list.map((i) => `${i.kind}:${i.id}`);

test("カードの置き場: 自分の発言から聞いたらその下、返答・作業の終わりから聞いたら次の自分の発言の手前（返答を割らない。作った順）", () => {
  const out = withChildCards(items(), [{ id: 12, parent_event_id: 2 }, { id: 11, parent_event_id: 3 }, { id: 10, parent_event_id: 1 }], false);
  assert.deepEqual(kinds(out), ["user:1", "child:10", "assistant:2", "end:3", "child:11", "child:12", "user:4", "assistant:5"]);
  // いちばん新しい返答から聞いたら、流れの最後
  assert.deepEqual(kinds(withChildCards(items(), [{ id: 10, parent_event_id: 5 }], false)).at(-1), "child:10");
});

test("カードの置き場: 聞いた記録がない・読んだ範囲より前は、最初から読んでいるときだけ先頭", () => {
  const later = items().slice(3);
  assert.deepEqual(kinds(withChildCards(later, [{ id: 10, parent_event_id: 2 }, { id: 11, parent_event_id: null }], true)), ["user:4", "assistant:5"]);
  assert.deepEqual(kinds(withChildCards(later, [{ id: 11, parent_event_id: null }], false)), ["child:11", "user:4", "assistant:5"]);
  assert.equal(withChildCards(later, [], false), later);
});

test("要約の知らせ: その親の子の要約だけを差し替える", () => {
  const card = (chatId: number, parentId: number) => ({ chat_id: chatId, parent_chat_id: parentId, activity: null, reply: null, handed: null, failure: null, last_activity_at: null, runtime: null, effort: null, origin_note: null, quote: null, ai_generation: 0 });
  const cards = [card(2, 1)];
  assert.deepEqual(applyChildCard(cards, 1, { type: "child_card", project_id: 1, card: { ...card(2, 1), failure: "x" } }).map((c) => c.failure), ["x"]);
  assert.equal(applyChildCard(cards, 1, { type: "child_card", project_id: 1, card: card(3, 9) }), cards);
});

test("カードの中身: 状態・2 行目・動かし方のバッジ（親と違う項目）。親へ渡し終えたら 1 行に畳む", () => {
  const parent = makeChat(1, { provider: "claude", permission_mode: "default" });
  const child = makeChat(2, { parent_chat_id: 1, status: "completed", unread: true, provider: "claude", permission_mode: "plan", title: "原因調べ" });
  const base = { chat_id: 2, parent_chat_id: 1, activity: null, failure: null, last_activity_at: null, runtime: null, effort: null, origin_note: null, quote: null, ai_generation: 0 };
  const open = childCardView(child, parent, { ...base, reply: { turn_event_id: 9, excerpt: "原因は A でした。" }, handed: null }, null);
  assert.equal(open.stateLabel, "未読");
  assert.deepEqual(open.line, { label: "結論", text: "原因は A でした。" });
  assert.equal(open.folded, false);
  assert.ok(open.spec.some((s) => s.differs), "親と違うモードは目立たせる");
  const handed = childCardView({ ...child, unread: false }, parent, { ...base, reply: { turn_event_id: 9, excerpt: "原因は A でした。" }, handed: { turn_event_id: 9, via: "send", at: "t", parent_event_id: 20 } }, null);
  assert.equal(handed.folded, true);
  assert.equal(handed.stateLabel, "親チャットに渡しました");
  assert.equal(handed.line, null);
});

test("カードの推論の深さとモデル: 実際の値が届くまでは選択値で補わず、前回実行値は次回用設定を変えても保つ", () => {
  const parent = makeChat(1, { provider: "claude" });
  const child = makeChat(2, { parent_chat_id: 1, provider: "claude", model: "haiku", effort: "low" });
  const base = { chat_id: 2, parent_chat_id: 1, activity: null, reply: null, handed: null, failure: null, last_activity_at: null, runtime: null, effort: null, origin_note: null, quote: null, ai_generation: 0 };
  const effortOf = (effort: { actual: string | null; planned: string | null }) => childCardView(child, parent, { ...base, effort }, null).spec.find((s) => s.key === "effort");
  assert.equal(effortOf({ actual: null, planned: "high" }), undefined);
  assert.deepEqual(effortOf({ actual: "medium", planned: "high" }), { key: "effort", text: "Medium", differs: false, changed: true });
  const none = childCardView(child, parent, base, null).spec;
  assert.equal(none.some((s) => s.key === "model" || s.key === "effort"), false);
  const kept = childCardView(child, parent, { ...base, runtime: { model: "claude-opus-5-5", effort: null, permission_mode: "default" }, effort: { actual: "high", planned: "high" } }, null).spec;
  assert.deepEqual(kept.filter((s) => s.key === "model" || s.key === "effort").map((s) => `${s.key}=${s.text}`), ["model=claude-opus-5-5", "effort=High"]);

  // 親の実行値（parentRuntime）があれば、親の次回用設定を変えても differs は反転しない
  const parentNextLow = makeChat(1, { provider: "claude", model: "haiku", effort: "low" });
  const stableSpec = childCardView(
    child,
    parentNextLow,
    { ...base, runtime: { model: "claude-opus-5-5", effort: null, permission_mode: "default" }, effort: { actual: "high", planned: "high" } },
    null,
    { model: "claude-opus-5-5", initEffort: null, permissionMode: "default", effort: { actual: "high", planned: "high" } },
  ).spec;
  assert.equal(stableSpec.some((s) => s.differs), false);
});

test("カードの名前: パソコンと同じく、見える名前は名前だけ（空なら代わりの名前）、読み上げの名前にはタスクの番号と状態を添える", () => {
  const parent = makeChat(1);
  const viewOf = (patch: Parameters<typeof makeChat>[1]) => childCardView(makeChat(2, { parent_chat_id: 1, ...patch }), parent, null, null);
  const task = viewOf({ title: "原因調べ", task: makeChatTask(63, "inherited", { state: "implementing" }) });
  assert.deepEqual([task.title, task.label], ["原因調べ", "0063 原因調べ ［実装中］"]);
  const plain = viewOf({ title: "", task: null });
  assert.deepEqual([plain.title, plain.label], ["Untitled Chat", "Untitled Chat"]);
});
