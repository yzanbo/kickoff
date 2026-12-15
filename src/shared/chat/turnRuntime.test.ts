// 作業ごとの実行値（モデル・推論の深さ）の束ね方（turnRuntime.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { eventSequence } from "@shared/chat/testing";
import { latestTurnRuntime } from "./turnRuntime";

test("前回の実行値を保持し、次の作業の実行値が届くまで切り替えない（予定だけでは切り替えない）", () => {
  const ev = eventSequence();
  const turn1 = [
    ev("user", { text: "1 回目" }),
    ev("effort", { level: "high", planned: true }),
    ev("init", { session_id: "s1", model: "gpt-6.3-astra", permission_mode: "auto", effort: "high" }),
    ev("effort", { level: "high" }),
    ev("result", { status: "completed" }),
  ];
  assert.deepEqual(latestTurnRuntime(turn1, { actualEffort: true }), {
    model: "gpt-6.3-astra",
    initEffort: null,
    permissionMode: "auto",
    effort: { actual: "high", planned: "high" },
  });

  // 2 回目が始まり予定 Low が記録されても、実行値が届くまでは 1 回目の値を保つ
  const turn2Pending = [...turn1, ev("user", { text: "2 回目" }), ev("effort", { level: "low", planned: true })];
  assert.deepEqual(latestTurnRuntime(turn2Pending, { actualEffort: true }), {
    model: "gpt-6.3-astra",
    initEffort: null,
    permissionMode: "auto",
    effort: { actual: "high", planned: "high" },
  });

  // 2 回目が実行値なしのまま失敗しても、1 回目の値を保つ
  const turn2FailedEarly = [...turn2Pending, ev("result", { status: "failed" })];
  assert.deepEqual(latestTurnRuntime(turn2FailedEarly, { actualEffort: true })?.model, "gpt-6.3-astra");
  assert.equal(latestTurnRuntime(turn2FailedEarly, { actualEffort: true })?.effort?.actual, "high");
});

test("次の作業で片方だけ実行値が届く場合、別の作業の値を混ぜず確認できた項目だけを返す", () => {
  const ev = eventSequence();
  const turn1 = [
    ev("user", { text: "1" }),
    ev("effort", { level: "high", planned: true }),
    ev("init", { session_id: "s1", model: "gemini-4-neon", permission_mode: "auto", effort: "high" }),
    ev("effort", { level: "high" }),
    ev("result", { status: "completed" }),
  ];

  // モデルだけ届いた場合（深さはまだ届いていない）: 1 回目の high を混ぜない
  const modelOnly = [
    ...turn1,
    ev("user", { text: "2" }),
    ev("effort", { level: "low", planned: true }),
    ev("init", { session_id: "s1", model: "gemini-pro-orchestrator-neon", permission_mode: "auto", effort: null }),
  ];
  assert.deepEqual(latestTurnRuntime(modelOnly, { actualEffort: true }), {
    model: "gemini-pro-orchestrator-neon",
    initEffort: null,
    permissionMode: "auto",
    effort: { actual: null, planned: "low" },
  });

  // 深さだけ先に届いた場合（init がまだ届いていない）: 1 回目の gemini-4-neon を混ぜない
  const effortOnly = [
    ...turn1,
    ev("user", { text: "2" }),
    ev("effort", { level: "low", planned: true }),
    ev("effort", { level: "low" }),
  ];
  assert.deepEqual(latestTurnRuntime(effortOnly, { actualEffort: true }), {
    model: null,
    initEffort: null,
    permissionMode: null,
    effort: { actual: "low", planned: "low" },
  });
});

test("モデルと深さが異なる順序で同じ作業に届いても両方揃う。サブエージェントの effort は混ぜない", () => {
  const ev = eventSequence();
  const effortBeforeInit = [
    ev("user", { text: "1" }),
    ev("effort", { level: "medium", planned: true }),
    ev("effort", { level: "high", agent_id: "sub-1" }),
    ev("effort", { level: "low" }),
    ev("init", { session_id: "s1", model: "gpt-6.3-astra", permission_mode: "default" }),
    ev("effort", { level: "xhigh", agent_id: "sub-2" }),
  ];
  assert.deepEqual(latestTurnRuntime(effortBeforeInit, { actualEffort: true }), {
    model: "gpt-6.3-astra",
    initEffort: null,
    permissionMode: "default",
    effort: { actual: "low", planned: "medium" },
  });

  const initBeforeEffort = [
    ev("user", { text: "1" }),
    ev("effort", { level: "high", planned: true }),
    ev("init", { session_id: "s1", model: "gpt-6.3-astra", permission_mode: "default" }),
    ev("effort", { level: "medium" }),
  ];
  assert.deepEqual(latestTurnRuntime(initBeforeEffort, { actualEffort: true }), {
    model: "gpt-6.3-astra",
    initEffort: null,
    permissionMode: "default",
    effort: { actual: "medium", planned: "high" },
  });
});

test("過去の記録: 選択値しかない場合・AI 切り替え後は null、init のみの旧記録は確認できた項目だけ返す", () => {
  const ev = eventSequence();
  // 実行値のない記録（user / result のみ・planned のみ）は null
  assert.equal(latestTurnRuntime([ev("user", { text: "1" }), ev("result", { status: "completed" })], { actualEffort: true }), null);
  assert.equal(latestTurnRuntime([ev("user", { text: "1" }), ev("effort", { level: "high", planned: true })], { actualEffort: true }), null);

  // 旧形式: actualEffort 対応 AI の init.effort（要求値・選択値由来）は実行値として採用しない（非対応 AI では initEffort に残す）
  const legacy = [ev("user", { text: "1" }), ev("init", { session_id: "s1", model: "claude-opus-5-5", effort: "high", permission_mode: "auto" }), ev("result", { status: "completed" })];
  assert.deepEqual(latestTurnRuntime(legacy, { actualEffort: true }), {
    model: "claude-opus-5-5",
    initEffort: null,
    permissionMode: "auto",
    effort: { actual: null, planned: null },
  });
  assert.deepEqual(latestTurnRuntime(legacy, { actualEffort: false }), {
    model: "claude-opus-5-5",
    initEffort: "high",
    permissionMode: "auto",
    effort: null,
  });

  // provider_switched より前の別 AI の実行値は引き継がない
  const switched = [...legacy, ev("provider_switched", { from: "claude", to: "codex" })];
  assert.equal(latestTurnRuntime(switched, { actualEffort: true }), null);
});

test("手動圧縮と進行中の追加発言: 手動圧縮で前回値を上書きせず、tell・pre_compact・自動圧縮で同一作業を分断しない", () => {
  const ev = eventSequence();
  const base = [
    ev("user", { text: "1 回目" }),
    ev("effort", { level: "high", planned: true }),
    ev("init", { session_id: "s1", model: "gpt-6.3-astra", permission_mode: "auto", effort: "high" }),
    ev("effort", { level: "high" }),
    ev("result", { status: "completed" }),
  ];

  // 手動圧縮ボタン（user・result なし）で別モデル/低深さ設定のまま実行しても前回値を保つ
  const afterButtonCompact = [
    ...base,
    ev("init", { session_id: "s1", model: "gpt-6.3-mini", permission_mode: "auto", effort: null }),
    ev("compact", { trigger: "manual", pre_tokens: 10_000 }),
  ];
  assert.deepEqual(latestTurnRuntime(afterButtonCompact, { actualEffort: true }), {
    model: "gpt-6.3-astra",
    initEffort: null,
    permissionMode: "auto",
    effort: { actual: "high", planned: "high" },
  });

  // チャット欄からの /compact 入力でも前回値を保つ
  const afterSlashCompact = [
    ...base,
    ev("user", { text: "/compact" }),
    ev("effort", { level: "low", planned: true }),
    ev("init", { session_id: "s1", model: "gpt-6.3-mini", permission_mode: "auto", effort: null }),
    ev("compact", { trigger: "manual", pre_tokens: 10_000 }),
    ev("result", { status: "completed" }),
  ];
  assert.deepEqual(latestTurnRuntime(afterSlashCompact, { actualEffort: true }), {
    model: "gpt-6.3-astra",
    initEffort: null,
    permissionMode: "auto",
    effort: { actual: "high", planned: "high" },
  });

  // 自動圧縮の pre_compact・作業中の追加発言 tell・自動 compact が挟まっても同一作業として束ねる
  const toldAndAutoCompact = [
    ...base,
    ev("user", { text: "2 回目" }),
    ev("effort", { level: "high", planned: true }),
    ev("init", { session_id: "s1", model: "claude-sonnet-5-5", permission_mode: "auto" }),
    ev("user", { text: "追加の指示" }),
    ev("user", { text: "圧縮前指示", pre_compact: true }),
    ev("compact", { trigger: "auto", pre_tokens: 120_000 }),
    ev("effort", { level: "medium" }),
  ];
  assert.deepEqual(latestTurnRuntime(toldAndAutoCompact, { actualEffort: true }), {
    model: "claude-sonnet-5-5",
    initEffort: null,
    permissionMode: "auto",
    effort: { actual: "medium", planned: "high" },
  });

  // result が欠落したまま次の init が来た場合も別ターンに分ける
  const missingResult = [
    ev("user", { text: "1" }),
    ev("effort", { level: "high", planned: true }),
    ev("init", { session_id: "s1", model: "gpt-6.3-astra", permission_mode: "default" }),
    ev("effort", { level: "high" }),
    ev("init", { session_id: "s1", model: "gpt-6.3-mini", permission_mode: "default" }),
  ];
  assert.deepEqual(latestTurnRuntime(missingResult, { actualEffort: true }), {
    model: "gpt-6.3-mini",
    initEffort: null,
    permissionMode: "default",
    effort: { actual: null, planned: null },
  });
});
