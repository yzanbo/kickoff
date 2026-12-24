import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence } from "@shared/chat/testing";
import { AI_SHOW_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { SHOW_VISUAL_RESULT_MARK, visualIdLine } from "@shared/chat/visualEvent";
import { autoHandoffVia, handoffAfterFor, handoffRequestExtra, handoffRequestPrompt, lastReplyOfTurn } from "./handoff";

test("handoffRequestPrompt: 子チャットの名前を頭の文に入れる（名前がなければ Untitled Chat）", () => {
  const text = handoffRequestPrompt("違いの調査");
  assert.ok(text.startsWith("親チャットに渡す依頼文を書いてください。\n\n"));
  assert.ok(text.includes("- 頭は「子チャット「違いの調査」で検討した結果、次をお願いします。」で始める。"));
  assert.ok(text.endsWith("- このあと依頼文を直すよう頼まれたら、直した依頼文の全文だけを書く。"));
  assert.ok(handoffRequestPrompt("  ").includes("子チャット「Untitled Chat」で検討した結果"));
});

test("handoffRequestPrompt / handoffRequestExtra: 追加の指示は終わりに足し、たたんだ発言に添えるために取り出せる", () => {
  const text = handoffRequestPrompt("違いの調査", "  手順は 3 つまでにまとめて\nテストの方針も入れて  ");
  assert.ok(text.endsWith("\n\n依頼文を書くときの、利用者からの追加の指示:\n手順は 3 つまでにまとめて\nテストの方針も入れて"));
  assert.equal(handoffRequestExtra(text), "手順は 3 つまでにまとめて\nテストの方針も入れて");
  // 空白だけなら足さない
  assert.equal(handoffRequestPrompt("違いの調査", "   "), handoffRequestPrompt("違いの調査"));
  assert.equal(handoffRequestExtra(handoffRequestPrompt("違いの調査")), null);
});

test("lastReplyOfTurn: 作業の終わりの直前のメインのひと続きの返答だけ（途中の文・サブエージェント・思考は入れない）", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "依頼文を", message_uuid: "u1" }),
    ev("text", { text: "確認します" }),
    ev("tool_use", { id: "t1", name: "Read", input: {} }),
    ev("tool_result", { tool_use_id: "t1", content: "x", is_error: false }),
    ev("text", { text: "サブの文", parent: "a1" }),
    ev("thinking", { text: "" }),
    ev("text", { text: "子チャット「x」で検討した結果、" }),
    ev("text", { text: "次をお願いします。" }),
    ev("result", { status: "completed" }),
    ev("user", { text: "次", message_uuid: "u2" }),
    ev("tool_use", { id: "t2", name: "Read", input: {} }),
    ev("result", { status: "completed" }),
  ];
  assert.equal(lastReplyOfTurn(events, events[8].id), "子チャット「x」で検討した結果、\n\n次をお願いします。");
  // 返答のない作業・知らない記録は null
  assert.equal(lastReplyOfTurn(events, events[11].id), null);
  assert.equal(lastReplyOfTurn(events, 9999), null);
});

test("lastReplyOfTurn: 返答のあとにワークフローが終わっても、最後の返答を取れる", () => {
  const ev = eventSequence();
  const run = { task_id: "w1", tool_use_id: null, name: "調査", run_id: null, script: null, session_id: "s1", status: "stopped" as const, phase: null, agents: [], duration_ms: 0 };
  const events = [ev("text", { text: "まとめです" }), ev("workflow", run), ev("workflow_end", { task_id: "w1" }), ev("result", { status: "completed" })];
  assert.equal(lastReplyOfTurn(events, events[3].id), "まとめです");
});

test("handoffAfterFor: 入力欄に入れたときは削除の代わりにアーカイブ", () => {
  assert.equal(handoffAfterFor("delete", "composer"), "archive");
  assert.equal(handoffAfterFor("delete", "send"), "delete");
  assert.equal(handoffAfterFor("archive", "composer"), "archive");
  assert.equal(handoffAfterFor("keep", "queue"), "keep");
});

test("autoHandoffVia: 「書けたら渡す」の頼みに答えて最後まで終わった作業だけ渡す（止めた・返答なし・あとから別の指示を伝えた作業は渡さない）", () => {
  const ev = eventSequence();
  const before = [ev("user", { text: "調べて", message_uuid: "u0" }), ev("text", { text: "原因は A" }), ev("result", { status: "completed" })];
  const ask = () => ev("user", { text: "依頼文を", message_uuid: "u1", handoff_request: true, handoff_auto: "queue" });
  const done = [...before, ask(), ev("text", { text: "次をお願いします。" }), ev("result", { status: "completed" })];
  assert.equal(autoHandoffVia(done, done.at(-1)!.id), "queue");
  // 前の作業（頼みではない）は渡さない
  assert.equal(autoHandoffVia(done, before.at(-1)!.id), null);
  const stopped = [ask(), ev("text", { text: "途中" }), ev("result", { status: "cancelled" })];
  assert.equal(autoHandoffVia(stopped, stopped.at(-1)!.id), null);
  const silent = [ask(), ev("tool_use", { id: "t", name: "Read", input: {} }), ev("result", { status: "completed" })];
  assert.equal(autoHandoffVia(silent, silent.at(-1)!.id), null);
  // 頼んだあとに別の指示を伝えたら、答えは頼みのものとは限らないので渡さない。圧縮の前後の指示は数えない
  const told = [ask(), ev("user", { text: "やっぱり別のことを", message_uuid: "u2" }), ev("text", { text: "別の答え" }), ev("result", { status: "completed" })];
  assert.equal(autoHandoffVia(told, told.at(-1)!.id), null);
  const compacted = [ask(), ev("user", { text: "圧縮後指示", message_uuid: "u3", post_compact: true }), ev("text", { text: "次をお願いします。" }), ev("result", { status: "completed" })];
  assert.equal(autoHandoffVia(compacted, compacted.at(-1)!.id), "queue");
});

test("lastReplyOfTurn: 最後の返答に図（新記録・未知ラッパー・過去図）を含め、別のツールの手前では区切る", () => {
  const ev = eventSequence();
  const events = [
    ev("user", { text: "依頼文を", message_uuid: "u1" }),
    ev("text", { text: "先に調べます" }),
    ev("tool_use", { id: "r1", name: "Read", input: {} }),
    ev("tool_result", { tool_use_id: "r1", content: "ok", is_error: false }),
    ev("text", { text: "前文です。" }),
    ev("tool_use", { id: "w1", name: "call_mcp_tool", input: {} }),
    ev("visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "構成図の解説", title: "構成図" }),
    ev("tool_result", { tool_use_id: "w1", content: `${SHOW_VISUAL_RESULT_MARK}${visualIdLine("v-11111111")}`, is_error: false }),
    ev("text", { text: "以上です。" }),
    ev("result", { status: "completed" }),
  ];
  assert.equal(lastReplyOfTurn(events, events.at(-1)!.id), "前文です。\n\n構成図の解説\n\n（図: 構成図）\n\n以上です。");

  const oldEvents = [
    ev("user", { text: "旧依頼", message_uuid: "u2" }),
    ev("tool_use", { id: "o1", name: AI_SHOW_VISUAL_TOOL, input: { kind: "svg", code: "<svg/>", lead: "旧解説", title: "旧図" } }),
    ev("tool_result", { tool_use_id: "o1", content: visualIdLine("v-22222222"), is_error: false }),
    ev("result", { status: "completed" }),
  ];
  assert.equal(lastReplyOfTurn(oldEvents, oldEvents.at(-1)!.id), "旧解説\n\n（図: 旧図）");

  const crossTurn = [
    ev("user", { text: "描いて", message_uuid: "u3" }),
    ev("visual", { action: "show", visual_id: "v-33333333", kind: "svg", code: "<svg/>", lead: "全体解説", title: "仮題" }),
    ev("result", { status: "completed" }),
    ev("user", { text: "改題して", message_uuid: "u4" }),
    ev("visual", { action: "update", visual_id: "v-33333333", code: "<svg>2</svg>", title: "確定題", title_changed: true }),
    ev("result", { status: "completed" }),
  ];
  assert.equal(lastReplyOfTurn(crossTurn, crossTurn[2].id), "全体解説\n\n（図: 確定題）");
});
