import { test } from "vitest";
import assert from "node:assert/strict";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { LateToolAnswers } from "./lateTools";

/** 送った文の控えと、消したチャット */
function setup() {
  const sent: [number, string][] = [];
  const gone = new Set<number>();
  const late = new LateToolAnswers({ send: async (chatId, text) => void sent.push([chatId, text]), exists: (chatId) => !gone.has(chatId), clock: manualClock() });
  return { sent, gone, late };
}

const done = { content: [{ type: "text" as const, text: "チャットを作りました" }] };

test("LateToolAnswers: ツールの待ち時間に上限のない AI（Claude・Codex）には先に答える関数を渡さない。Gemini は上限 3 分の 2/3 で先に答える", () => {
  const { late } = setup();
  const turn = new AbortController().signal;
  assert.equal(late.forTurn(1, "claude", turn), null);
  assert.equal(late.forTurn(1, "codex", turn), null);
  assert.equal(late.forTurn(1, "gemini", turn)?.lateAnswer.afterMs, 120_000);
});

test("LateToolAnswers: 終わった結果は次の指示で伝える。止めた作業・あとで止めた・消したチャットには伝えない", async () => {
  const { late, sent, gone } = setup();
  const first = late.forTurn(1, "gemini", new AbortController().signal)!;
  first.lateAnswer.deliver("create_chat", done);
  await Promise.resolve();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 1);
  assert.match(sent[0][1], /^Kickoff からの知らせ（利用者の発言ではありません）:\n先ほど「まだ終わっていません」と答えた create_chat が終わりました。/);

  // 作業を止めた（その作業の印）
  const turn = new AbortController();
  const stopped = late.forTurn(1, "gemini", turn.signal)!;
  turn.abort();
  assert.equal(stopped.signal.aborted, true, "待っている承認と実行も止まる");
  stopped.lateAnswer.deliver("create_chat", done);

  // 作業が終わったあとにチャットを止めた: 待っていたものは止まり、次の作業は新しい印で動く
  const waiting = late.forTurn(1, "gemini", new AbortController().signal)!;
  late.stop(1);
  assert.equal(waiting.signal.aborted, true);
  waiting.lateAnswer.deliver("update_chat", done);
  assert.equal(late.forTurn(1, "gemini", new AbortController().signal)?.signal.aborted, false);

  // 消したチャット・アプリを終えたとき
  const deleted = late.forTurn(2, "gemini", new AbortController().signal)!;
  gone.add(2);
  deleted.lateAnswer.deliver("move_note", done);
  const closing = late.forTurn(3, "gemini", new AbortController().signal)!;
  late.stopAll();
  assert.equal(closing.signal.aborted, true);
  await Promise.resolve();
  assert.equal(sent.length, 1);
});
