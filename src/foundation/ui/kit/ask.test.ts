import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { sendEach, setAskHost, type AskRequest } from "./ask";

/** お知らせのダイアログに OK で答え、出た依頼を覚える */
function asked(): AskRequest[] {
  const list: AskRequest[] = [];
  setAskHost((req) => {
    list.push(req);
    if (req.kind === "confirm") req.resolve(true, [], "");
  });
  onTestFinished(() => setAskHost(undefined));
  return list;
}

test("sendEach は断られても残りを送り、送る前に断ったものと合わせて最後に 1 回だけ知らせる（並べるのは 5 件まで）", async () => {
  const list = asked();
  const sent: number[] = [];
  await sendEach([1, 2, 3, 4, 5, 6], { title: "足せませんでした", nameOf: (n) => `「${n}」`, skipped: ["「0」: もうあります"] }, async (n) => {
    sent.push(n);
    if (n % 2 === 0) throw new Error(`${n} は偶数です`);
  });
  assert.deepEqual(sent, [1, 2, 3, 4, 5, 6]);
  assert.equal(list.length, 1);
  const [req] = list;
  assert.equal(req?.title, "4 件は足せませんでした");
  assert.equal(req?.message, ["「0」: もうあります", "「2」: 2 は偶数です", "「4」: 4 は偶数です", "「6」: 6 は偶数です"].join("\n"));
});

test("sendEach は全部送れて断ったものもなければ知らせない", async () => {
  const list = asked();
  await sendEach(["a", "b"], { title: "足せませんでした", nameOf: (s) => s }, async () => undefined);
  assert.equal(list.length, 0);
});
