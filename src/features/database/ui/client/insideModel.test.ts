import assert from "node:assert/strict";
import { test } from "vitest";
import { insideAfterShown, insideAfterTab } from "./insideModel";

test("全 DB の右でタブを押したとき: 選んでいる接続とは別の接続のタブなら、その接続へ左の選択を移す（接続がもうなくても移す）", () => {
  assert.equal(insideAfterTab(1, { connection_id: 2 }), 2);
  // 選んでいる接続のタブ・押したタブが分からないときは移さない
  assert.equal(insideAfterTab(1, { connection_id: 1 }), null);
  assert.equal(insideAfterTab(1, undefined), null);
  // 全 DB でない（右サイドバーの DB など）なら移さない
  assert.equal(insideAfterTab(null, { connection_id: 2 }), null);
});

test("全 DB の右で表のタブが替わったとき: 別の接続のタブに替わったら（閉じて隣へ移ったときも）その接続へ移し、替わっていなければ移さない", () => {
  const a = { key: "t-a", connection_id: 1 };
  const b = { key: "t-b", connection_id: 2 };
  // 接続 1 のタブを閉じて、隣の接続 2 のタブが表に出た
  assert.equal(insideAfterShown(1, "t-a", b), 2);
  // 同じ接続のほかのタブ・タブがなくなった・全 DB でないときは移さない
  assert.equal(insideAfterShown(1, "t-a2", a), null);
  assert.equal(insideAfterShown(1, "t-a", null), null);
  assert.equal(insideAfterShown(null, "t-a", b), null);
  // 左で接続 2 を選び直した直後: 表のタブ（接続 1）は替わっていないので、選択を接続 1 へ引き戻さない
  assert.equal(insideAfterShown(2, "t-a", a), null);
});
