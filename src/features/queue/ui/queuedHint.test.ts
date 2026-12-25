import assert from "node:assert/strict";
import { test } from "vitest";
import { relayMessage } from "@shared/chat/prompts";
import { autoWaitOf, headStateOf, nextQueuedText, queuedHint } from "./queuedHint";
import { newReservation, type MoveReservation } from "@shared/chat/reservation";
import type { QueuedMessage } from "@shared/chat/types";
import { makeQueuedMessage } from "@shared/chat/testing";

const noStops = { paused: false, stops: [] };
const line0 = { paused: false, stops: [0] };
const base = { busy: true, collapsed: false };
const hintText = (...args: Parameters<typeof queuedHint>) => queuedHint(...args).text;

test("queuedHint: 次の指示の書き直しが終わるのを待っているときだけ、送信の準備ができたと伝える", () => {
  assert.equal(hintText(noStops, { ...base, busy: false, readyForEdit: true }), "次の指示の送信準備ができています。書き直しを保存すると送ります");
  // 作業中・送れなかったなど、書き直しを待っているのでなければ、いつもの案内
  assert.equal(hintText(noStops, base), "終わったら順に送ります");
  assert.equal(hintText(noStops, { ...base, busy: false }), "自動で送れませんでした。行の「すぐ送る」で送れます");
});

test("queuedHint: 作業が終わって 1 件目の上の線で待っているときは、止めているでも送れなかったでもなく、線を消すと続くと伝える", () => {
  assert.equal(hintText(line0, { ...base, busy: false }), "一時停止の線まで送りました。線を消すと続きを送ります");
  assert.equal(hintText(line0, { ...base, busy: false, collapsed: true }), "一時停止中");
  // 止めておくにしているときは、そちらを伝える
  assert.equal(hintText({ paused: true, stops: [0] }, { ...base, busy: false }), "止めています。行の「すぐ送る」で 1 件ずつ送れます");
});

test("nextQueuedText: 畳んだ 1 行の「次:」は挟む行の名前", () => {
  const row = (text: string, action?: "compact" | "clear") => makeQueuedMessage(text, action ? { [action]: true } : {});
  assert.equal(nextQueuedText(row("", "compact")), "会話を圧縮");
  assert.equal(nextQueuedText(row("c", "clear")), "コンテキストを消去");
});

test("nextQueuedText: サブエージェントに「あとで」伝える指示は、前置きを隠して宛先と本文の初めの行", () => {
  const relay: QueuedMessage = { id: "r", text: relayMessage("a1", "調べもの", "README も見て\n2 行目"), options: {}, attachments: [], created_at: "" };
  assert.equal(nextQueuedText(relay), "伝える → 調べもの: README も見て");
});

test("送信待ちの案内: 起動したときの確かめを待っている間は、決めるまで送らないことをほかより先に、短く伝える（詳しくは入力欄の上の再開の確かめ）", () => {
  assert.equal(hintText(noStops, { busy: false, collapsed: true, held: true }), "決めるまで送りません");
  assert.equal(hintText(line0, { busy: false, collapsed: false, held: true }), "決めるまで送りません");
});

test("送信待ちの案内: ノートの準備を待つ間は、書き直しの途中でも待つ理由を伝える（保存しても送らないため）。確かめを待つ間は、そちらが先", () => {
  const autoWait = "話者の分析が終わったら";
  assert.equal(hintText(noStops, { busy: false, collapsed: true, readyForEdit: true, autoWait }), "話者の分析が終わったら送ります");
  assert.equal(hintText(noStops, { busy: false, collapsed: false, held: true, autoWait }), "決めるまで送りません");
});

test("autoWaitOf: 済めば自動で送るのは、ノートの準備と作業場所の片付けを待つときだけ（信頼などの、人が決めるものは入れない）", () => {
  const note_wait = "話者の分析が終わったら";
  assert.equal(autoWaitOf({ waiting: "note", note_wait }), note_wait);
  assert.equal(autoWaitOf({ waiting: "workplace", note_wait: null }), "作業場所の片付けが終わったら");
  for (const waiting of ["trust", "paused", "reservation", null] as const) assert.equal(autoWaitOf({ waiting, note_wait: null }), null);
});

test("1 件目が作業場所を移す予約なら、用意中か答えを待っているかを伝える（止めているときと、作業が終われば進むときは、いつもの案内。移すだけの予約は移す先を名前にする）", () => {
  const reserved = (patch: Partial<MoveReservation>): QueuedMessage => ({
    ...makeQueuedMessage(""),
    move: { ...newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: "/wt", carry: false, new_chat: false, move_only: true }), ...patch },
  });
  const idle = { ...base, busy: false };
  assert.equal(hintText(noStops, { ...idle, head: reserved({ stage: "making" }) }), "移り終わったら順に送ります");
  assert.equal(hintText(noStops, { ...idle, head: reserved({ wait: "failed" }) }), "予約の答えを待っています");
  assert.equal(hintText(noStops, { ...idle, head: reserved({}) }), "");
  // 作業中: いまの作業が終わっても進まない予約だけ、答えを待っていると伝える
  for (const wait of ["stopped", "failed", "restarted", "unsent"] as const) assert.equal(hintText(noStops, { ...base, head: reserved({ wait }) }), "予約の答えを待っています", wait);
  assert.equal(hintText({ ...noStops, reserved_follows: true }, { ...base, head: reserved({ wait: "stopped" }) }), "終わったら順に送ります");
  assert.equal(hintText(noStops, { ...base, head: reserved({}) }), "終わったら順に送ります");
  assert.equal(hintText({ paused: true, stops: [] }, { ...idle, collapsed: true, head: reserved({}) }), "止めています");
  assert.equal(nextQueuedText(reserved({})), "本体へ移る");
});

test("線の色を付けるのは、線のことを伝える案内だけ（作業中は線があれば、作業が終わったら 1 件目の上の線で待っているとき）", () => {
  const stop = (...args: Parameters<typeof queuedHint>) => queuedHint(...args).stop;
  const idle = { ...base, busy: false };
  const at = (k: number) => ({ paused: false, stops: [k] });
  assert.deepEqual([stop(at(2), base), stop(at(0), base), stop(at(0), idle)], [true, true, true]);
  assert.deepEqual([stop(noStops, base), stop(at(2), idle), stop({ paused: true, stops: [0] }, base)], [false, false, false]);
  for (const other of [{ readyForEdit: true }, { held: true }, { autoWait: "話者の分析が終わったら" }]) assert.equal(stop(line0, { ...idle, ...other }), false, JSON.stringify(other));
  // 予約の答えを待っていると伝える間は、後ろに線があっても付けない
  const failed: QueuedMessage = { ...makeQueuedMessage(""), move: { ...newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: "/wt", carry: false, new_chat: false, move_only: true }), wait: "failed" } };
  assert.deepEqual(queuedHint(at(1), { ...base, head: failed }), { text: "予約の答えを待っています", stop: false });
});

test("headStateOf: 決めるまで送らないのは、信頼と起動したときの確かめだけ。書き直しの準備ができたと伝えるのは、保存すれば送れるときだけ", () => {
  const idle = { asking: false, editingNext: true, busy: false, paused: false };
  const queue = { waiting: null, note_wait: null, waiting_edit: true };
  const heldBy = (waiting: Parameters<typeof headStateOf>[0]["waiting"], asking = false) => headStateOf({ ...queue, waiting }, { ...idle, asking }).held;
  assert.deepEqual([heldBy("trust"), heldBy(null, true), heldBy("workplace"), heldBy("note"), heldBy(null)], [true, true, false, false, false]);
  const ready = (patch: Partial<typeof idle>, core: Partial<Parameters<typeof headStateOf>[0]> = {}) => headStateOf({ ...queue, ...core }, { ...idle, ...patch }).readyForEdit;
  assert.equal(ready({}), true);
  assert.deepEqual([ready({ busy: true }), ready({ paused: true }), ready({ editingNext: false }), ready({}, { waiting_edit: false })], [false, false, false, false]);
  assert.deepEqual([ready({}, { waiting: "workplace" }), ready({}, { waiting: "note", note_wait: "話者の分析が終わったら" })], [false, false]);
});
