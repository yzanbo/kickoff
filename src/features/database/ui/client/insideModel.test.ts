import assert from "node:assert/strict";
import { test } from "vitest";
import { insideAfterTab } from "./insideModel";

test("全 DB の右でタブを押したとき: 選んでいる接続とは別の接続のタブなら、その接続へ左の選択を移す（接続がもうなくても移す）", () => {
  assert.equal(insideAfterTab(1, { connection_id: 2 }), 2);
  // 選んでいる接続のタブ・押したタブが分からないときは移さない
  assert.equal(insideAfterTab(1, { connection_id: 1 }), null);
  assert.equal(insideAfterTab(1, undefined), null);
  // 全 DB でない（右サイドバーの DB など）なら移さない
  assert.equal(insideAfterTab(null, { connection_id: 2 }), null);
});
