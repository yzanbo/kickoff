// 計画モードの作業の終わりの操作（計画の文書を開く・この計画で進める）の判定
import { test } from "vitest";
import assert from "node:assert/strict";
import { makeEvent } from "@shared/chat/testing";
import { modeAfterPlan, planReadyOf } from "./planReady";

const PLAN_FILE = "/home/brain/s-1/implementation_plan.md";
const plan = (id: number, extra: { planFilePath?: string; parent?: string } = {}) =>
  makeEvent(id, "tool_use", { id: `p-${id}`, name: "ExitPlanMode", input: { plan: "# 計画", ...(extra.planFilePath ? { planFilePath: extra.planFilePath } : {}) }, ...(extra.parent ? { parent: extra.parent } : {}) });

test("計画で進められる作業: いちばん新しい作業で計画を提示し、最後まで終わり、そのあと発言していないとき", () => {
  const base = [makeEvent(1, "user", { text: "計画して" }), makeEvent(2, "text", { text: "書きました" })];
  assert.deepEqual(planReadyOf([...base, plan(3, { planFilePath: PLAN_FILE }), makeEvent(4, "result", { status: "completed" })]), { resultId: 4, planFile: PLAN_FILE });
  assert.deepEqual(planReadyOf([...base, plan(3), makeEvent(4, "result", { status: "completed" })]), { resultId: 4, planFile: null }, "場所がなければ文書のボタンは出さない");
  // 終わりのあとのお知らせは見ない
  assert.equal(planReadyOf([...base, plan(3), makeEvent(4, "result", { status: "completed" }), makeEvent(5, "notice", { message: "…" })])?.resultId, 4);
});

test("計画で進められない: 止めた・失敗した・あとで発言した・前の作業の計画・サブエージェントの計画", () => {
  const user = makeEvent(1, "user", { text: "計画して" });
  assert.equal(planReadyOf([user, plan(2), makeEvent(3, "result", { status: "cancelled" })]), undefined);
  assert.equal(planReadyOf([user, plan(2), makeEvent(3, "result", { status: "failed" })]), undefined);
  assert.equal(planReadyOf([user, plan(2), makeEvent(3, "result", { status: "completed" }), makeEvent(4, "user", { text: "次" })]), undefined);
  assert.equal(planReadyOf([plan(2), makeEvent(3, "result", { status: "completed" }), makeEvent(4, "result", { status: "completed" })]), undefined);
  assert.equal(planReadyOf([user, plan(2, { parent: "agent-1" }), makeEvent(3, "result", { status: "completed" })]), undefined);
  assert.equal(planReadyOf([]), undefined);
});

test("戻すモード: チャットの既定のモード（既定が計画のみなら毎回確認）", () => {
  assert.equal(modeAfterPlan("auto"), "auto");
  assert.equal(modeAfterPlan("acceptEdits"), "acceptEdits");
  assert.equal(modeAfterPlan("plan"), "default");
});
