import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence, makeChat } from "@shared/chat/testing";
import { CARD_EXCERPT_MAX, childCardOf, excerptOf, hasFreshReply, leadingQuote, type ChildCardSource } from "./cards";

/** 材料（省いた項目は「何もない」） */
function source(patch: Partial<ChildCardSource> & Pick<ChildCardSource, "tail">, chat: Parameters<typeof makeChat>[1] = {}): ChildCardSource {
  return { chat: makeChat(2, { parent_chat_id: 1, ...chat }), handoff: null, handedEventId: null, runtimeEvents: [], firstNotice: null, firstUser: null, lastActivityAt: null, aiGeneration: 0, ...patch };
}

test("書き出し: 空白をまとめて 1 行にし、上限で切る", () => {
  assert.equal(excerptOf("  原因は\n\n zod の  版の差でした。 "), "原因は zod の 版の差でした。");
  const long = excerptOf("あ".repeat(CARD_EXCERPT_MAX + 10));
  assert.equal(long.length, CARD_EXCERPT_MAX + 1);
  assert.ok(long.endsWith("…"));
});

test("要約: 作業中は、いちばん新しい作業の最後のツールの呼び出しを「いまの動き」にする（引数は文字・数・真偽の値だけを短く）", () => {
  const ev = eventSequence();
  const tail = [
    ev("user", { text: "調べて" }),
    ev("text", { text: "見てみます" }),
    ev("tool_use", { id: "c1", name: "Read", input: { file_path: "a.ts" } }),
    ev("tool_use", { id: "c2", name: "Write", input: { file_path: "b.ts", content: "x".repeat(1000), nested: { a: 1 }, limit: 5, force: true } }),
  ];
  const card = childCardOf(source({ tail }, { status: "running" }), 1);
  assert.equal(card.activity?.name, "Write");
  assert.deepEqual(Object.keys(card.activity!.input).sort(), ["content", "file_path", "force", "limit"]);
  assert.equal(String(card.activity!.input.content).length, 301);
  // 作業中でなければ出さない。作業の終わり・自分の発言より前の呼び出しも数えない
  assert.equal(childCardOf(source({ tail }, { status: "completed" }), 1).activity, null);
  assert.equal(childCardOf(source({ tail: [...tail, ev("result", { status: "completed" }), ev("user", { text: "次" })] }, { status: "running" }), 1).activity, null);
});

test("要約: 返答は、返答のあるいちばん新しい最後まで終わった作業の、最後のひと続きの文（止めた・失敗した作業は数えない）", () => {
  const ev = eventSequence();
  const first = [ev("user", { text: "1" }), ev("text", { text: "確認します" }), ev("tool_use", { id: "c1", name: "Read", input: {} }), ev("text", { text: "原因は A でした。" }), ev("result", { status: "completed" })];
  const firstEnd = first.at(-1)!.id;
  const cancelled = [ev("user", { text: "2" }), ev("text", { text: "途中の文" }), ev("result", { status: "cancelled" })];
  const card = childCardOf(source({ tail: [...first, ...cancelled] }), 1);
  assert.deepEqual(card.reply, { turn_event_id: firstEnd, excerpt: "原因は A でした。" });
  assert.equal(childCardOf(source({ tail: cancelled }), 1).reply, null);
});

test("要約: 失敗の理由はチャットの行の error、なければ終わりのほうの失敗の文。失敗でなければ出さない", () => {
  const ev = eventSequence();
  const tail = [ev("user", { text: "1" }), ev("error", { message: "通信が切れました" }), ev("result", { status: "failed", text: "止まりました" })];
  assert.equal(childCardOf(source({ tail }, { status: "failed", error: "上限に達しました" }), 1).failure, "上限に達しました");
  assert.equal(childCardOf(source({ tail }, { status: "failed" }), 1).failure, "止まりました");
  assert.equal(childCardOf(source({ tail: tail.slice(0, 2) }, { status: "failed" }), 1).failure, "通信が切れました");
  assert.equal(childCardOf(source({ tail }, { status: "completed" }), 1).failure, null);
});

test("要約: 渡した記録・実際に動いた値・始めたときのお知らせ・最後に動いた時刻・AI が作った世代を写す", () => {
  const ev = eventSequence();
  const end = ev("result", { status: "completed" });
  const handoff = ev("handoff", { via: "composer", parent_chat_id: 1, turn_event_id: end.id }, { created_at: "2026-01-02T03:04:05.000Z" });
  const card = childCardOf(
    source({
      tail: [end],
      handoff,
      handedEventId: 77,
      runtimeEvents: [ev("init", { session_id: "s", model: "m-1", effort: null })],
      firstNotice: ev("notice", { message: "親のチャット「親」の会話を引き継いで始めました" }),
      lastActivityAt: "2026-01-02T03:04:06.000Z",
      aiGeneration: 1,
    }),
    1,
  );
  assert.deepEqual(card.handed, { turn_event_id: end.id, via: "composer", at: "2026-01-02T03:04:05.000Z", parent_event_id: 77 });
  assert.deepEqual(card.runtime, { model: "m-1", effort: null, permission_mode: null });
  assert.equal(card.origin_note, "親のチャット「親」の会話を引き継いで始めました");
  assert.equal(card.last_activity_at, "2026-01-02T03:04:06.000Z");
  assert.equal(card.ai_generation, 1);
  assert.equal(card.parent_chat_id, 1);
});

test("引用: 最初の発言の頭の引用（> の行の続き）の書き出しだけを取る。頭が引用でなければ null", () => {
  assert.equal(leadingQuote("> ①セッションの期限が\n> 切れても戻らない\n\nこれはなぜ？"), "①セッションの期限が 切れても戻らない");
  assert.equal(leadingQuote("これはなぜ？\n> あとの引用"), null);
  assert.equal(leadingQuote(""), null);
  const ev = eventSequence();
  assert.equal(childCardOf(source({ tail: [], firstUser: ev("user", { text: "> 選んだ文\n\n聞くこと" }) }), 1).quote, "選んだ文");
});

test("渡したあとの新しい答え: いちばん新しい返答が、最後に渡した作業より後ろのときだけ", () => {
  const handed = { turn_event_id: 10, via: "composer" as const, at: "t", parent_event_id: null };
  assert.equal(hasFreshReply({ reply: { turn_event_id: 20, excerpt: "新" }, handed }), true);
  assert.equal(hasFreshReply({ reply: { turn_event_id: 10, excerpt: "同" }, handed }), false);
  assert.equal(hasFreshReply({ reply: { turn_event_id: 20, excerpt: "新" }, handed: null }), false);
  assert.equal(hasFreshReply({ reply: null, handed }), false);
});

test("カードの実行値: 次の作業の実行値が届くまで前回のモデルと深さを保ち、切り替えたらその作業で確認できた項目だけを出す", () => {
  const ev = eventSequence();
  assert.equal(childCardOf(source({ tail: [] }), 1).effort, null);
  assert.equal(childCardOf(source({ tail: [] }), 1).runtime, null);
  const turn1 = [
    ev("user", { text: "1" }),
    ev("effort", { level: "high", planned: true }),
    ev("init", { session_id: "s1", model: "gpt-6.3-astra", permission_mode: "auto" }),
    ev("effort", { level: "high" }),
    ev("result", { status: "completed" }),
  ];
  // 2 回目の予定だけ届いた段階では 1 回目の実行値を保つ
  const pendingTurn2 = [...turn1, ev("user", { text: "2" }), ev("effort", { level: "low", planned: true })];
  const kept = childCardOf(source({ tail: [], runtimeEvents: pendingTurn2 }, { provider: "codex" }), 1);
  assert.equal(kept.runtime?.model, "gpt-6.3-astra");
  assert.deepEqual(kept.effort, { actual: "high", planned: "high" });
  // 2 回目のモデルだけ届いたら 2 回目に切り替え、1 回目の high は残さない
  const partialTurn2 = [...pendingTurn2, ev("init", { session_id: "s1", model: "gpt-6.3-mini", permission_mode: "auto" })];
  const switched = childCardOf(source({ tail: [], runtimeEvents: partialTurn2 }, { provider: "codex" }), 1);
  assert.equal(switched.runtime?.model, "gpt-6.3-mini");
  assert.deepEqual(switched.effort, { actual: null, planned: "low" });
});
