import assert from "node:assert/strict";
import { test } from "vitest";
import { subagentCounts, subagentLineOf } from "./subagentLine";

test("サブエージェントの 2 行目: 完了は親への報告の書き出し、止まったものは理由（通信・出力の上限・知らせの文）。出すものがなければ null", () => {
  assert.deepEqual(subagentLineOf({ status: "completed" }, "足りないテストは 4 件。\nroutes が優先"), { kind: "report", text: "足りないテストは 4 件。 routes が優先" });
  assert.equal(subagentLineOf({ status: "completed" }, undefined), null);
  assert.deepEqual(subagentLineOf({ status: "failed", network: true, summary: "API Error" }, undefined), { kind: "reason", text: "通信が切れて止まりました" });
  assert.deepEqual(subagentLineOf({ status: "failed", summary: "max_output_tokens" }, undefined), { kind: "reason", text: "1 回の返答で書ける量の上限で止まりました" });
  assert.deepEqual(subagentLineOf({ status: "stopped", summary: "利用者が止めました" }, "途中の報告"), { kind: "reason", text: "利用者が止めました" });
  assert.equal(subagentLineOf({ status: "stopped" }, "途中の報告"), null);
});

test("乗せたときの数: 分かるものだけを 1 行ずつ", () => {
  assert.deepEqual(subagentCounts({ toolUses: 3, tokens: 1200, durationMs: 6000 }).length, 3);
  assert.deepEqual(subagentCounts({ toolUses: 3 }), ["ツール 3 回"]);
  assert.deepEqual(subagentCounts({}), []);
});
