import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_QUEUE_STATE } from "@shared/chat/chatLive";
import { makeChatLive, makeQueuedMessage } from "@shared/chat/testing";
import { compactHoldOf, compactingLabel, compactsAfterTurn, HOLD_TEXTS, reservedRow } from "./compactHold";

test("「いま」を預かる間: 圧縮前指示の作業中 → 圧縮中 → 圧縮が終わったら預からない", () => {
  assert.equal(compactHoldOf(makeChatLive({})), null);
  assert.equal(compactHoldOf(makeChatLive({ phase: "running" })), null);
  assert.equal(compactHoldOf(makeChatLive({ phase: "awaiting_compact" })), "awaiting");
  assert.equal(compactHoldOf(makeChatLive({ phase: "compacting" })), "compacting");
});

test("作業中に頼んだ圧縮の予約は compaction の after_turn から", () => {
  assert.equal(compactsAfterTurn(makeChatLive({ compaction: { awaiting: true, after_turn: true } })), true);
  assert.equal(compactsAfterTurn(makeChatLive({})), false);
});

test("reservedRow: コアが予約とした（reserved）ときだけ、送信待ちのいちばん上の行", () => {
  const row = (text: string, action?: "compact" | "clear") => makeQueuedMessage(text, action ? { [action]: true } : {});
  const compact = row("", "compact");
  const queue = { ...EMPTY_QUEUE_STATE, messages: [compact, row("2")] };
  assert.equal(reservedRow({ ...queue, reserved: "compact" }), compact);
  assert.equal(reservedRow(queue), null);
});

test("compactingLabel: 自動か手でか", () => {
  assert.equal(compactingLabel("auto"), "会話を自動で圧縮しています");
  assert.equal(compactingLabel("manual"), "会話を圧縮しています");
});

test("HOLD_TEXTS: 案内のキーの部分はいまのキーから作り、キーのないものは省く", () => {
  const keys = { send: "Enter", now: "⌘Enter", later: "⇧⌘Enter", newline: "⇧Enter" };
  assert.equal(HOLD_TEXTS.compacting.placeholder(keys), "会話を圧縮しています。Enter で送ると、圧縮が終わったら（圧縮後指示があればその次に）伝えます（⇧⌘Enter であとで送る）");
  assert.equal(HOLD_TEXTS.awaiting.placeholder({ ...keys, send: null, later: null }), "会話の圧縮を待っています。送ると、圧縮が終わったら（圧縮後指示があればその次に）伝えます");
});
