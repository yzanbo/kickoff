// 子チャットのカード要約を DB から読み直すテスト（readChildCard）: 既定・調整・次回設定変更・再表示・選択値のみの過去記録
import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { readChildCard } from "./cards";

test("readChildCard: 作業ごとに確認できたモデルと深さを読み、次回用設定を変えても次の実行値が届くまで前回値を保つ", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp", provider: "codex" });
  const parent = store.chats.create({ project_id: project.id, provider: "codex", title: "親", status: "completed", model: "gpt-6.3-astra", effort: "high" });
  const child = store.chats.create({ project_id: project.id, parent_chat_id: parent.id, provider: "codex", title: "子", status: "completed", model: null, effort: null });

  // 1 回目: 既定で開始し、CLI が gpt-6.3-astra / high を適用
  store.events.add(child.id, { type: "user", text: "1 回目", message_uuid: "u-1" });
  store.events.add(child.id, { type: "effort", level: null, planned: true });
  store.events.add(child.id, { type: "init", session_id: "th-1", model: "gpt-6.3-astra", permission_mode: "auto", effort: null });
  store.events.add(child.id, { type: "effort", level: "high" });
  store.events.add(child.id, { type: "result", status: "completed" });

  // 次回用の設定を Low / 別モデルに変更（まだ送信前）
  const updated = store.chats.update(child.id, { model: "gpt-6.3-mini", effort: "low" });
  const afterSettingChange = readChildCard(store, updated, parent.id);
  assert.equal(afterSettingChange.runtime?.model, "gpt-6.3-astra");
  assert.deepEqual(afterSettingChange.effort, { actual: "high", planned: null });

  // 2 回目を送信（予定 Low のみ記録・実行値未着）→ 依然として前回の値を保つ
  store.events.add(child.id, { type: "user", text: "2 回目", message_uuid: "u-2" });
  store.events.add(child.id, { type: "effort", level: "low", planned: true });
  const beforeTurn2Runtime = readChildCard(store, updated, parent.id);
  assert.equal(beforeTurn2Runtime.runtime?.model, "gpt-6.3-astra");
  assert.deepEqual(beforeTurn2Runtime.effort, { actual: "high", planned: null });

  // 2 回目のモデルだけ届く → 2 回目に切り替わり、1 回目の high は混ぜない
  store.events.add(child.id, { type: "init", session_id: "th-1", model: "gpt-6.3-mini", permission_mode: "auto", effort: "low" });
  const afterTurn2Model = readChildCard(store, updated, parent.id);
  assert.equal(afterTurn2Model.runtime?.model, "gpt-6.3-mini");
  assert.deepEqual(afterTurn2Model.effort, { actual: null, planned: "low" });

  // 2 回目の深さも届く → 両方揃う
  store.events.add(child.id, { type: "effort", level: "low" });
  const afterTurn2Effort = readChildCard(store, updated, parent.id);
  assert.equal(afterTurn2Effort.runtime?.model, "gpt-6.3-mini");
  assert.deepEqual(afterTurn2Effort.effort, { actual: "low", planned: "low" });
});

test("readChildCard: 選択値しか残っていない過去の記録では runtime・effort ともに null を返す", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp", provider: "gemini" });
  const parent = store.chats.create({ project_id: project.id, provider: "gemini", title: "親", status: "completed", model: "gemini-4-neon", effort: "high" });
  const legacyChild = store.chats.create({ project_id: project.id, parent_chat_id: parent.id, provider: "gemini", title: "過去の子", status: "completed", model: "claude-sonnet-5-5", effort: "low" });
  store.events.add(legacyChild.id, { type: "user", text: "古い質問", message_uuid: "u-old" });
  store.events.add(legacyChild.id, { type: "text", text: "古い返答" });
  store.events.add(legacyChild.id, { type: "result", status: "completed" });

  const card = readChildCard(store, legacyChild, parent.id);
  assert.equal(card.runtime, null);
  assert.equal(card.effort, null);
});

test("readChildCard: 深さが init より先に届く順序・調整された値・片方だけの作業で別の作業の値が並ばない", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp", provider: "gemini" });
  const parent = store.chats.create({ project_id: project.id, provider: "gemini", title: "親", status: "completed", model: "gemini-4-neon", effort: "high" });
  const child = store.chats.create({ project_id: project.id, parent_chat_id: parent.id, provider: "gemini", title: "子", status: "completed", model: "claude-sonnet-5-5", effort: "xhigh" });

  // 1 回目: effort が init より先に届き、予定 xhigh が high に調整された
  store.events.add(child.id, { type: "user", text: "1 回目", message_uuid: "u-1" });
  store.events.add(child.id, { type: "effort", level: "xhigh", planned: true });
  store.events.add(child.id, { type: "effort", level: "high" });
  store.events.add(child.id, { type: "init", session_id: "ag-1", model: "claude-sonnet-5-5", permission_mode: "auto", effort: "high" });
  store.events.add(child.id, { type: "result", status: "completed" });
  const turn1 = readChildCard(store, child, parent.id);
  assert.equal(turn1.runtime?.model, "claude-sonnet-5-5");
  assert.deepEqual(turn1.effort, { actual: "high", planned: "xhigh" });

  // 2 回目: 深さだけ先に届いた時点では、1 回目のモデル claude-sonnet-5-5 を並べない
  store.events.add(child.id, { type: "user", text: "2 回目", message_uuid: "u-2" });
  store.events.add(child.id, { type: "effort", level: "low", planned: true });
  store.events.add(child.id, { type: "effort", level: "low" });
  const turn2EffortOnly = readChildCard(store, child, parent.id);
  assert.equal(turn2EffortOnly.runtime?.model, null);
  assert.deepEqual(turn2EffortOnly.effort, { actual: "low", planned: "low" });

  // 2 回目のモデル（深さなしのモデル）が後から届いた場合
  store.events.add(child.id, { type: "init", session_id: "ag-1", model: "gemini-4-neon", permission_mode: "auto", effort: "low" });
  const turn2Both = readChildCard(store, child, parent.id);
  assert.equal(turn2Both.runtime?.model, "gemini-4-neon");
  assert.deepEqual(turn2Both.effort, { actual: "low", planned: "low" });
});

test("readChildCard: サブエージェントの effort が 250 件以上あってもメインの実行値を押し出さない", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: "/tmp", provider: "codex" });
  const parent = store.chats.create({ project_id: project.id, provider: "codex", title: "親", status: "completed", model: "gpt-6.3-astra", effort: "high" });
  const child = store.chats.create({ project_id: project.id, parent_chat_id: parent.id, provider: "codex", title: "子", status: "completed", model: null, effort: null });

  store.events.add(child.id, { type: "user", text: "1 回目", message_uuid: "u-1" });
  store.events.add(child.id, { type: "effort", level: "high", planned: true });
  store.events.add(child.id, { type: "init", session_id: "th-1", model: "gpt-6.3-astra", permission_mode: "auto", effort: null });
  store.events.add(child.id, { type: "effort", level: "high" });
  for (let i = 0; i < 250; i++) {
    store.events.add(child.id, { type: "effort", level: "low", agent_id: `sub-${i}` });
  }
  store.events.add(child.id, { type: "result", status: "completed" });

  const card = readChildCard(store, child, parent.id);
  assert.equal(card.runtime?.model, "gpt-6.3-astra");
  assert.deepEqual(card.effort, { actual: "high", planned: "high" });
});
