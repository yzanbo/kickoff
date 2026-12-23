import assert from "node:assert/strict";
import { test } from "vitest";
import { queueModeTexts, type SendKeyLabels } from "./QueueModeToggle";

const keys: SendKeyLabels = { send: "Enter", now: "⌘Enter", later: "⇧⌘Enter", newline: "⇧Enter" };
const none: SendKeyLabels = { send: null, now: null, later: null, newline: null };

test("queueModeTexts: 案内のキーの部分は、いまのキーから作る", () => {
  assert.equal(queueModeTexts(true, false, "now", keys).placeholder, "作業中です。Enter でいま送ります（止めずに、いまのやり取りに足す。⇧⌘Enter であとで送る）");
  assert.equal(queueModeTexts(true, false, "later", keys).placeholder, "作業中です。Enter であとで送ります（終わったら順に送る。⌘Enter でいま送る）");
  assert.equal(queueModeTexts(false, true, "now", keys).placeholder, "送信待ちがあります。Enter でいま送ります（送信待ちより先に。⇧⌘Enter であとで送る）");
  assert.equal(queueModeTexts(false, true, "later", keys).sendLabel, "あとで送る（送信待ちの最後に）");
  assert.deepEqual(queueModeTexts(false, false, "now", keys), { placeholder: "続けて指示する（Enter で送信、⇧Enter で改行）" });
});

test("queueModeTexts: キーのないものは、その部分を省く（どれもなければ括弧ごと）", () => {
  assert.equal(queueModeTexts(true, false, "now", none).placeholder, "作業中です。いま送ります（止めずに、いまのやり取りに足す）");
  assert.equal(queueModeTexts(false, true, "later", { ...keys, now: null }).placeholder, "送信待ちがあります。Enter であとで送ります（送信待ちの最後に足す）");
  assert.equal(queueModeTexts(false, false, "later", none).placeholder, "続けて指示する");
  assert.equal(queueModeTexts(false, false, "later", { ...none, newline: "⇧Enter" }).placeholder, "続けて指示する（⇧Enter で改行）");
});

test("queueModeTexts: ノートの準備を待つ間は、作業中か・送り方に関係なく、待つ理由と「あとで送る」", () => {
  const texts = { placeholder: "話者の分析が終わったら、順に送ります", sendLabel: "あとで送る" };
  assert.deepEqual(queueModeTexts(false, false, "now", keys, "話者の分析が終わったら"), texts);
  assert.deepEqual(queueModeTexts(true, true, "now", keys, "話者の分析が終わったら"), texts);
  // 送信待ちを止めているなど、準備が終わっても送られないとき
  const blocked = { placeholder: "すぐには送らず、送信待ちの最後に足します", sendLabel: "あとで送る（送信待ちの最後に）" };
  assert.deepEqual(queueModeTexts(false, true, "now", keys, "話者の分析が終わったら", true), blocked);
});
