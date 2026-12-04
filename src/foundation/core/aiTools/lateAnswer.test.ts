import { test } from "vitest";
import assert from "node:assert/strict";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { answerInTime, lateAnswerText, waitingAnswer } from "./lateAnswer";
import type { ToolResult } from "./tool";

const text = (t: string): ToolResult => ({ content: [{ type: "text", text: t }] });

/** 外から終わらせるツールの実行と、伝えた結果の控え */
function setup(afterMs = 120_000) {
  const clock = manualClock();
  const delivered: [string, ToolResult][] = [];
  let finish!: (r: ToolResult) => void;
  let fail!: (e: unknown) => void;
  const running = new Promise<ToolResult>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const late = { afterMs, clock, deliver: (tool: string, result: ToolResult) => void delivered.push([tool, result]) };
  return { clock, delivered, finish, fail, answer: answerInTime("create_chat", running, late) };
}

test("answerInTime: 上限より前に終われば結果をそのまま返し、あとで伝えない（時計が進んでも）", async () => {
  const s = setup();
  s.finish(text("作りました"));
  assert.deepEqual(await s.answer, text("作りました"));
  assert.equal(s.clock.pending, 0, "先に答えるタイマーは外す");
  await s.clock.advance(200_000);
  assert.deepEqual(s.delivered, []);
});

test("answerInTime: 終わらなければ afterMs で「まだ終わっていません」を返し、あとで終わった結果を 1 回だけ伝える", async () => {
  const s = setup();
  let done = false;
  void s.answer.then(() => (done = true));
  await s.clock.advance(119_999);
  assert.equal(done, false);
  await s.clock.advance(1);
  assert.deepEqual(await s.answer, waitingAnswer("create_chat"));
  assert.deepEqual(s.delivered, []);
  s.finish(text("作りました"));
  await s.clock.advance(0);
  assert.deepEqual(s.delivered, [["create_chat", text("作りました")]]);
});

test("answerInTime: 先に答えたあとに投げた失敗は、失敗の結果として伝える", async () => {
  const s = setup(10);
  await s.clock.advance(10);
  await s.answer;
  s.fail(new Error("壊れました"));
  await s.clock.advance(0);
  assert.deepEqual(s.delivered, [["create_chat", { content: [{ type: "text", text: "壊れました" }], isError: true }]]);
});

test("lateAnswerText: 利用者の発言でないと分かる頭・終わったか失敗したか・結果の文（画像は印）", () => {
  assert.equal(lateAnswerText("create_chat", text("チャット 3 を作りました")), "Kickoff からの知らせ（利用者の発言ではありません）:\n先ほど「まだ終わっていません」と答えた create_chat が終わりました。結果:\nチャット 3 を作りました");
  const failed = lateAnswerText("db_query", { content: [{ type: "text", text: "断られました" }, { type: "image", data: "x", mimeType: "image/png" }], isError: true });
  assert.match(failed, /db_query が失敗しました。結果:\n断られました\n（画像）$/);
  assert.match(lateAnswerText("x", { content: [] }), /（結果の文はありません）$/);
});
