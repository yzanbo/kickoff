import assert from "node:assert/strict";
import { test } from "vitest";
import { chatLabelParts, chatLabelText, chatSearchText } from "./chatLabel";
import { makeChat, makeChatTask } from "./testing";
import { UNTITLED_CHAT_TITLE } from "./types";

const taskChat = makeChat(1, { title: "ツールパネルでタスクを管理する", task: makeChatTask(63, "direct", { state: "impl_waiting" }) });

test("chatLabelText: タスクのチャットは番号を前に付けて状態を添え、ないチャットは名前だけ（chatName と同じ）", () => {
  assert.equal(chatLabelText(taskChat, "ui"), "0063 ツールパネルでタスクを管理する ［実装待ち］");
  assert.equal(chatLabelText(makeChat(2, { title: "調査" }), "ui"), "調査");
  assert.equal(chatLabelText({ title: "大きな番号", task: { number: 10000, state: "done" } }, "ui"), "10000 大きな番号 ［完了］");
});

test("chatLabelText: 空の名前は代わりの文（画面は Untitled Chat・AI は（名前なし））。番号と状態はそのまま付ける", () => {
  assert.equal(chatLabelText({ title: null, task: null }, "ui"), UNTITLED_CHAT_TITLE);
  assert.equal(chatLabelText(makeChat(3, { title: "  " }), "ai"), "（名前なし）");
  assert.equal(chatLabelText({ title: "", task: { number: 5, state: "cancelled" } }, "ai"), "0005 （名前なし） ［取消］");
});

test("chatLabelText: maxName は名前だけを切り、番号と状態は切らない（絵文字を割らない）", () => {
  assert.equal(chatLabelText(taskChat, "ui", { maxName: 5 }), "0063 ツールパ… ［実装待ち］");
  assert.equal(chatLabelText(makeChat(4, { title: "短い名前" }), "ui", { maxName: 5 }), "短い名前");
  assert.equal(chatLabelText(makeChat(5, { title: "😀😀😀😀😀😀" }), "ui", { maxName: 3 }), "😀😀…");
});

test("chatLabelParts: 画面が分けて描く名前と、タスクの番号・状態（タスクがなければ task は null）", () => {
  assert.deepEqual(chatLabelParts(taskChat, "ui"), { name: "ツールパネルでタスクを管理する", task: { number: "0063", state: "impl_waiting" } });
  assert.deepEqual(chatLabelParts(makeChat(6, { title: "" }), "ui"), { name: UNTITLED_CHAT_TITLE, task: null });
});

test("chatSearchText: 番号は 4 桁と数のどちらの書き方でも、名前と続けても当たる。状態の文は入れない", () => {
  const text = chatSearchText(taskChat).toLowerCase();
  for (const query of ["0063", "63", "63 ツール", "タスク"]) assert.ok(text.includes(query), query);
  assert.ok(!text.includes("実装待ち"));
  assert.equal(chatSearchText(makeChat(7, { title: "調査" })), "調査");
});

test("project: ほかのプロジェクトと区別が要る所は番号の前にプロジェクトの名前を付け（名前で探すときも）、タスクのないチャットには付けない", () => {
  assert.equal(chatLabelText(taskChat, "ui", { project: "kickoff" }), "kickoff 0063 ツールパネルでタスクを管理する ［実装待ち］");
  assert.equal(chatLabelText(taskChat, "ui", { project: "kickoff", maxName: 5 }), "kickoff 0063 ツールパ… ［実装待ち］");
  assert.deepEqual(chatLabelParts(taskChat, "ui", { project: "共通" }), { name: "ツールパネルでタスクを管理する", task: { number: "共通 0063", state: "impl_waiting" } });
  assert.equal(chatLabelText(taskChat, "ui", { project: null }), chatLabelText(taskChat, "ui"));
  assert.equal(chatLabelText(makeChat(8, { title: "調査" }), "ui", { project: "kickoff" }), "調査");
  const text = chatSearchText(taskChat, { project: "kickoff" }).toLowerCase();
  for (const query of ["kickoff 0063", "0063", "63 ツール"]) assert.ok(text.includes(query), query);
  assert.equal(chatSearchText(makeChat(9, { title: "調査" }), { project: "kickoff" }), "調査");
});
