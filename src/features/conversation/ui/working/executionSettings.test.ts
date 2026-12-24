import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { makeChat, makeEvent } from "@shared/chat/testing";
import { WorkingExecutionBadges } from "./WorkingExecution";
import { workingExecutionOf } from "./executionSettings";

const start = "2026-11-17T00:00:10.000Z";
const before = "2026-11-17T00:00:09.000Z";
const after = "2026-11-17T00:00:11.000Z";

test("実行開始の通知があれば実際のモデル・深さ・権限を優先する（実際の深さを知らせない AI）", () => {
  const chat = makeChat(1, { provider: "copilot", model: "gpt-6.1-sol", effort: "max", permission_mode: "default", fast_mode: false, turn_started_at: start });
  const init = makeEvent(1, "init", { session_id: "s", model: "gpt-6.1-terra", effort: "xhigh", permission_mode: "auto" }, { created_at: after });
  assert.deepEqual(workingExecutionOf(chat, [init], []), {
    provider: "copilot", model: "gpt-6.1-terra", effort: "xhigh", permission: "auto", fastRequested: false, ultracode: false,
  });
});

test("今回の開始通知がまだなければ前回の通知を使わず、チャットで送った選択を表示する", () => {
  const chat = makeChat(1, { provider: "copilot", model: "opus", effort: "high", permission_mode: "plan", fast_mode: true, turn_started_at: start });
  const old = makeEvent(1, "init", { session_id: "old", model: "old-model", effort: "low" }, { created_at: before });
  const done = makeEvent(2, "result", { status: "completed" }, { created_at: before });
  const expected = { provider: "copilot", model: "opus", effort: "high", permission: "plan", fastRequested: true, ultracode: false };
  assert.deepEqual(workingExecutionOf(chat, [old], []), expected);
  assert.deepEqual(workingExecutionOf(chat, [old, done], []), expected);
  const failed = makeEvent(3, "error", { message: "失敗" }, { created_at: after });
  const staleInit = makeEvent(4, "init", { session_id: "old", model: "old-model" }, { created_at: after });
  assert.deepEqual(workingExecutionOf(chat, [staleInit, failed], []), expected);
  assert.deepEqual(workingExecutionOf({ ...chat, turn_started_at: null }, [old], []), expected);
});

test("通知の明示的な null は深さを指定しないことを表し、途中の追加指示では実行を取り違えない", () => {
  const chat = makeChat(1, { provider: "copilot", effort: "high", turn_started_at: start });
  const init = makeEvent(1, "init", { session_id: "s", effort: null }, { created_at: after });
  const followup = makeEvent(2, "user", { text: "追加" }, { created_at: after });
  assert.equal(workingExecutionOf(chat, [init, followup], []).effort, null);
});

test("作業中のバッジに AI・モデル・推論・権限・Fast の指定を出し、未知の値も隠さない", () => {
  const chat = makeChat(1, { provider: "copilot", model: "gpt-6.1-terra", effort: "high", permission_mode: "auto", fast_mode: true });
  const execution = workingExecutionOf(chat, [], []);
  const html = renderToStaticMarkup(createElement(WorkingExecutionBadges, { execution, model: "Terra 6.1" }));
  for (const text of ["今回の実行設定", "GitHub Copilot", "モデル: Terra 6.1", "推論: High", "権限: Auto mode", "Fast 指定"]) {
    assert.ok(html.includes(text), text);
  }
  const fallback = renderToStaticMarkup(createElement(WorkingExecutionBadges, {
    execution: { ...execution, provider: "cursor", model: null, effort: null, permission: "other", fastRequested: false }, model: "既定",
  }));
  for (const text of ["Cursor", "モデル: 既定", "推論: 既定", "権限: other", "Fast 指定なし"]) {
    assert.ok(fallback.includes(text), text);
  }
});

test("実際の深さ: 実際の値を知らせる AI は、この作業の実際の値だけを出し（届くまでは出さない）、予定と違えば太字にする", () => {
  const chat = makeChat(1, { provider: "claude", model: "opus", effort: "high", turn_started_at: start });
  const oldPlan = makeEvent(1, "effort", { level: "low", planned: true }, { created_at: before });
  const oldActual = makeEvent(2, "effort", { level: "low" }, { created_at: before });
  const plan = makeEvent(3, "effort", { level: "high", planned: true }, { created_at: after });
  const sub = makeEvent(4, "effort", { level: "max", agent_id: "a1" }, { created_at: after });
  const actual = makeEvent(5, "effort", { level: "medium" }, { created_at: after });
  // 前の作業の実際の値は数えない。この作業の予定だけ・記録がまだないときは、届くまで出さない
  for (const events of [[oldPlan, oldActual, plan, sub], [oldPlan, oldActual], []]) assert.deepEqual(pick(workingExecutionOf(chat, events, [])), [null, "pending", undefined]);
  const ran = workingExecutionOf(chat, [oldPlan, oldActual, plan, sub, actual], []);
  assert.deepEqual(pick(ran), ["medium", "actual", "high"]);
  const render = (execution: ReturnType<typeof workingExecutionOf>) => renderToStaticMarkup(createElement(WorkingExecutionBadges, { execution, model: "Opus" }));
  assert.doesNotMatch(render(workingExecutionOf(chat, [plan], [])), /推論/);
  assert.match(render(ran), /class="working-execution-item changed" title="推論の深さ: Medium">推論: Medium/);
});

test("ultracode は、オンで、動いているモデルが対応しないと分かっていないときだけ出す", () => {
  const model = (value: string, efforts: ModelOption["efforts"]): ModelOption => ({ value, label: value, description: "", efforts, supports_auto_mode: true, supports_fast_mode: false });
  const models = [model("claude-opus-5-5", ["low", "xhigh"]), model("claude-opus-4-6", ["low"])];
  const chat = makeChat(1, { provider: "claude", model: "claude-opus-5-5", ultracode: true, turn_started_at: start });
  const ran = makeEvent(1, "init", { session_id: "s", model: "claude-opus-4-6" }, { created_at: after });
  assert.equal(workingExecutionOf(chat, [], models).ultracode, true);
  assert.equal(workingExecutionOf(chat, [ran], models).ultracode, false);
  assert.equal(workingExecutionOf(chat, [ran], []).ultracode, true);
  assert.equal(workingExecutionOf({ ...chat, ultracode: false }, [], models).ultracode, false);
  const render = (ultracode: boolean) => renderToStaticMarkup(createElement(WorkingExecutionBadges, { execution: { ...workingExecutionOf(chat, [], models), ultracode }, model: "Opus" }));
  assert.match(render(true), />ultracode</);
  assert.doesNotMatch(render(false), /ultracode/);
});

const pick = (e: ReturnType<typeof workingExecutionOf>) => [e.effort, e.effortSource, e.effortPlanned];
