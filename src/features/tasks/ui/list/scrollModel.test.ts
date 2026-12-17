import assert from "node:assert/strict";
import { test } from "vitest";
import { increasedNumbers, mergeScrollJob, nothingToWaitFor, scrollTargetOf, scrollTopToReveal, type ScrollJob } from "./scrollModel";

const job = (part: Partial<ScrollJob>): ScrollJob => mergeScrollJob(null, part);

test("increasedNumbers: 前になかった番号だけ（減っただけ・同じなら空）", () => {
  assert.deepEqual(increasedNumbers([1], [2, 1]), [2]);
  assert.deepEqual(increasedNumbers([1, 2], [1]), []);
  assert.deepEqual(increasedNumbers([1, 2], [1, 2]), []);
  assert.deepEqual(increasedNumbers([], [3, 4]), [3, 4]);
});

test("mergeScrollJob: 待つ間に重なったきっかけを 1 つにまとめる（同じ番号は重ねない）", () => {
  const first = job({ increased: [1, 2] });
  assert.deepEqual(first, { increased: [1, 2], selected: false, shown: false });
  assert.deepEqual(mergeScrollJob(first, { selected: true, increased: [2, 3] }), { increased: [1, 2, 3], selected: true, shown: false });
  assert.deepEqual(mergeScrollJob(first, { shown: true }), { increased: [1, 2], selected: false, shown: true });
});

test("scrollTargetOf: 1 つ増えたらその行", () => {
  assert.equal(scrollTargetOf(job({ increased: [3] }), [1, 3], null), 3);
  // 増えた行がもう目立っていない（すぐ外れた）
  assert.equal(scrollTargetOf(job({ increased: [3] }), [1], null), null);
});

test("scrollTargetOf: 2 つ同時に増えたら、選び直したチャットのタスク。それが増えた中になければ中央のチャットのタスク", () => {
  // 親（中央・0001）の見えていない子チャット（0002）を開いた: 選択は子チャット
  assert.equal(scrollTargetOf(job({ increased: [1, 2], selected: true }), [1, 2], 2), 2);
  // 選択がまだ届いていない・ほかのチャットの選択
  assert.equal(scrollTargetOf(job({ increased: [1, 2] }), [1, 2], null), 1);
  assert.equal(scrollTargetOf(job({ increased: [1, 2] }), [1, 2, 5], 5), 1);
  // 選択が増えた中にあれば、選択のきっかけがまだなくてもそちら（同じ操作の選択が後から届く）
  assert.equal(scrollTargetOf(job({ increased: [1, 2] }), [1, 2], 2), 2);
});

test("scrollTargetOf: 新しい選択だけなら選び直したチャットのタスク。この一覧で目立っていなければ動かさない", () => {
  assert.equal(scrollTargetOf(job({ selected: true }), [1, 2], 2), 2);
  assert.equal(scrollTargetOf(job({ selected: true }), [1, 2], null), null);
  // 選んだチャットのタスクがまだ目立っていない（チャットを読み込む前）
  assert.equal(scrollTargetOf(job({ selected: true }), [1], 2), null);
});

test("scrollTargetOf: 見えるようになったら、選び直したチャットのタスク、なければ目立たせる行の先頭（中央のチャットのタスク）", () => {
  assert.equal(scrollTargetOf(job({ shown: true }), [1, 2], 2), 2);
  assert.equal(scrollTargetOf(job({ shown: true }), [1, 2], null), 1);
  assert.equal(scrollTargetOf(job({ shown: true }), [], null), null);
});

test("nothingToWaitFor: 見えているチャットをすべて読めていて、選択がない・見えているチャットなら、行き先が決まらなくても待たない", () => {
  // タスクのないチャット・ほかのプロジェクトのチャットを選んだ、灰色の行のない一覧を出した
  assert.equal(nothingToWaitFor([3, 10], [10, 3], 3), true);
  assert.equal(nothingToWaitFor([3, 10], [3, 10], null), true);
  // ボードなど、チャットを開いていない
  assert.equal(nothingToWaitFor([], [], null), true);
  // 一覧にないアーカイブ済みのチャットの行を取っている間は待つ（届けば灰色の行が増える）
  assert.equal(nothingToWaitFor([3, 10], [10], 10), false);
  // 選択がまだ見えていないチャット（右の欄が先に変わり、中央の URL が後から変わるとき）は待つ
  assert.equal(nothingToWaitFor([3], [3], 12), false);
});

test("scrollTopToReveal: すべて見えていれば動かさない（null）", () => {
  const view = { top: 100, bottom: 400, scrollTop: 50 };
  assert.equal(scrollTopToReveal(view, { top: 100, bottom: 120 }), null);
  assert.equal(scrollTopToReveal(view, { top: 380, bottom: 400 }), null);
});

test("scrollTopToReveal: 下に隠れていれば行の下を、上に隠れていれば行の上を、すき間だけ離して端に合わせる", () => {
  const view = { top: 100, bottom: 400, scrollTop: 50 };
  // 下に 100 隠れている（一部だけ見えている行も隠れていると数える）
  assert.equal(scrollTopToReveal(view, { top: 480, bottom: 500 }, 4), 154);
  assert.equal(scrollTopToReveal(view, { top: 390, bottom: 410 }, 4), 64);
  // 上に隠れている
  assert.equal(scrollTopToReveal(view, { top: 60, bottom: 80 }, 4), 6);
  // 先頭の近くでは 0 より上へは動かさない
  assert.equal(scrollTopToReveal({ top: 100, bottom: 400, scrollTop: 10 }, { top: 80, bottom: 100 }, 4), 0);
});

test("scrollTopToReveal: 行が見えている範囲より高ければ、行の上を合わせる", () => {
  const view = { top: 100, bottom: 200, scrollTop: 0 };
  assert.equal(scrollTopToReveal(view, { top: 300, bottom: 450 }, 4), 196);
});
