// 確かめを出す条件と順（［実行する］の前・［完了にする］の前。片付けの確かめ confirmClosing も）
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { makeTaskSummary } from "@shared/tasks/testing";
import type { TaskWait } from "@shared/tasks/waits";
import { setAskHost } from "@/foundation/ui/kit/ask";
import { confirmClosing } from "@/features/tasks/ui/closing/confirmClosing";
import { confirmStartWaits } from "./waitActions";

const wait = (number: number, state: TaskWait["state"]): TaskWait => ({ id: number, number, name: `タスク${number}`, state, reason: null, created_at: "2026-12-01T00:00:00Z" });
const waiting = makeTaskSummary(117, { state: "design_checking", waits: [wait(126, "implementing")] });
const free = makeTaskSummary(117, { state: "design_checking", waits: [wait(126, "done")] });

/** 出た確かめの見出しを覚え、answers の順に答える（足りなければ「はい」） */
function answering(...answers: boolean[]) {
  const asked: string[] = [];
  setAskHost((req) => {
    if (req.kind !== "confirm") throw new Error(`確かめではない: ${req.kind}`);
    asked.push(req.title);
    req.resolve(answers.shift() ?? true, [], "");
  });
  onTestFinished(() => setAskHost(undefined));
  return asked;
}

test("［実行する］の前: 実装を新しく始めるときだけ聞く。続き・状態を変えないボタン・済んでいる相手だけなら聞かない", async () => {
  const asked = answering(false);
  assert.equal(await confirmStartWaits(waiting, "design_checking", "impl_step_writing"), false);
  assert.deepEqual(asked, ["0126 がまだ完了していません。始めますか？"]);
  assert.equal(await confirmStartWaits(waiting, "implementing", "implementing"), true);
  assert.equal(await confirmStartWaits(waiting, "design_checking", null), true);
  assert.equal(await confirmStartWaits(free, "design_checking", "impl_step_writing"), true);
  assert.equal(asked.length, 1);
  assert.equal(await confirmStartWaits(waiting, "design_checking", "impl_step_writing"), true);
});

test("［完了にする］の前: 完了待ち → 消えるコミットの順に聞き、やめたら続きは聞かない。取消では完了待ちを聞かない", async () => {
  const WAITS = "待っているタスクがまだ完了していません。完了にしますか？";
  const COMMITS = "コミットごと消しますか？";
  const both = answering();
  assert.equal(await confirmClosing(waiting, "・a: 1 件"), true);
  assert.deepEqual(both, [WAITS, COMMITS]);
  const stopped = answering(false);
  assert.equal(await confirmClosing(waiting, "・a: 1 件"), false);
  assert.deepEqual(stopped, [WAITS]);
  const second = answering(true, false);
  assert.equal(await confirmClosing(waiting, "・a: 1 件"), false);
  assert.deepEqual(second, [WAITS, COMMITS]);
  const none = answering();
  assert.equal(await confirmClosing(free, null), true);
  assert.equal(await confirmClosing(null, null), true);
  assert.deepEqual(none, []);
  // 取消・待ちが済んでいるときも、消えるコミットは確かめる
  for (const waiter of [null, free]) {
    const commits = answering(false);
    assert.equal(await confirmClosing(waiter, "・a: 1 件"), false);
    assert.deepEqual(commits, [COMMITS]);
  }
});
