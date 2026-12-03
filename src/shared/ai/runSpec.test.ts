import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { chatRunSpec, findModel, runSpecItems, runSpecTip, subagentRunSpec, type RunSpecSource } from "./runSpec";

/** チャットの選択（既定は Claude・指定なし・毎回確認） */
const makeChat = (_id: number, patch: Partial<RunSpecSource> = {}): RunSpecSource => ({ provider: "claude", model: null, effort: null, permission_mode: "default", fast_mode: false, ...patch });

const model = (value: string, label: string, patch: Partial<ModelOption> = {}): ModelOption => ({ value, label, description: "", efforts: ["low", "medium", "high", "xhigh", "max"], supports_auto_mode: true, supports_fast_mode: true, ...patch });

const CLAUDE = [model("opus", "Opus 5.5", { resolved_model: "claude-opus-5-5", is_default: true, default_effort: "high" }), model("haiku", "Haiku 5.5", { resolved_model: "claude-haiku-5-5" })];
const CODEX = [model("gpt-5.5", "GPT-5.5", { efforts: ["low", "medium", "high", "xhigh"], supports_fast_mode: null }), model("gpt-mini", "GPT mini", { efforts: [] })];

/** 項目の文（~: 予定 = 薄く出す / !: 実際の値が予定と違う / *: 親と違う） */
const texts = (items: ReturnType<typeof runSpecItems>) => items.map((i) => `${i.key}=${i.text}${i.planned ? "~" : ""}${i.changed ? "!" : ""}${i.differs ? "*" : ""}`);

test("モデルを探す: 選んだ値・別名の指す ID・日付付きの ID のどれでも見つける", () => {
  assert.equal(findModel(CLAUDE, "opus")?.label, "Opus 5.5");
  assert.equal(findModel(CLAUDE, "claude-haiku-5-5")?.label, "Haiku 5.5");
  assert.equal(findModel(CLAUDE, "claude-haiku-5-5-20261001")?.label, "Haiku 5.5");
  assert.equal(findModel(CLAUDE, "claude-haiku-5-50"), undefined);
});

test("チャットの札: AI → モデル → 深さ → モードの順に並べ、Fast はオンで、できる AI のときだけ出す", () => {
  const chat = makeChat(1, { model: "opus", effort: "xhigh", permission_mode: "auto", fast_mode: true });
  assert.deepEqual(texts(runSpecItems(chatRunSpec(chat, null, CLAUDE), null)), ["provider=Claude Code", "model=Opus 5.5", "effort=Extra high", "mode=Auto mode", "fast=Fast"]);
  const codex = makeChat(2, { provider: "codex", model: "gpt-5.5", effort: "medium", permission_mode: "plan", fast_mode: true });
  assert.deepEqual(texts(runSpecItems(chatRunSpec(codex, null, CODEX), null)), ["provider=Codex", "model=GPT-5.5", "effort=Medium", "mode=計画のみ"]);
});

test("チャットの札: 選んでいない（既定）ときは、実際に動いた値・一覧の既定を出して「既定」と添える。どれも分からなければ出さない", () => {
  const chat = makeChat(1, { model: null, effort: null });
  const ran = chatRunSpec(chat, { model: "claude-haiku-5-5-20261001", effort: "medium" }, CLAUDE);
  assert.deepEqual([ran.model, ran.effort], [{ label: "Haiku 5.5", preset: true }, { level: "medium", preset: true }]);
  const listed = chatRunSpec(chat, null, CLAUDE);
  assert.deepEqual([listed.model, listed.effort], [{ label: "Opus 5.5", preset: true }, { level: "high", preset: true }]);
  const unknown = chatRunSpec(chat, null, []);
  assert.deepEqual([unknown.model, unknown.effort], [null, null]);
  assert.deepEqual(texts(runSpecItems(unknown, null)), ["provider=Claude Code", "mode=毎回確認"]);
  assert.match(runSpecTip(listed, null), /モデル: Opus 5.5（既定）\n推論の深さ: High（既定）/);
  assert.match(runSpecTip(unknown, null), /モデル: 分からない（記録にない）\n推論の深さ: 分からない（記録にない）/);
});

test("チャットの札: そのモデルで選べない深さは、実際に動く深さに寄せる。深さのないモデルでは深さを出さず「分からない」とも言わない", () => {
  const max = makeChat(1, { provider: "codex", model: "gpt-5.5", effort: "max" });
  assert.deepEqual(chatRunSpec(max, null, CODEX).effort, { level: "xhigh", preset: false });
  const mini = chatRunSpec(makeChat(2, { provider: "codex", model: "gpt-mini", effort: "high" }), null, CODEX);
  assert.equal(mini.effort, null);
  assert.equal(runSpecTip(mini, null), "AI: Codex\nモデル: GPT mini\nモード: 毎回確認");
});

test("親と違う項目: 違うものだけに印を付け、乗せたときの文に親の値を添える（分からない項目は違うと言わない）", () => {
  const parent = chatRunSpec(makeChat(1, { model: "opus", effort: "high", permission_mode: "auto" }), null, CLAUDE);
  const same = chatRunSpec(makeChat(2, { model: "opus", effort: "high", permission_mode: "auto" }), null, CLAUDE);
  assert.ok(runSpecItems(same, parent).every((i) => !i.differs));
  const child = chatRunSpec(makeChat(3, { provider: "codex", model: "gpt-5.5", effort: "medium", permission_mode: "auto" }), null, CODEX);
  assert.deepEqual(texts(runSpecItems(child, parent)), ["provider=Codex*", "model=GPT-5.5*", "effort=Medium*", "mode=Auto mode"]);
  assert.equal(runSpecTip(child, parent), "AI: Codex（親は Claude Code）\nモデル: GPT-5.5（親は Opus 5.5）\n推論の深さ: Medium（親は High）\nモード: Auto mode");
  const fast = chatRunSpec(makeChat(4, { model: "opus", effort: "high", permission_mode: "auto", fast_mode: true }), null, CLAUDE);
  assert.match(runSpecTip(fast, parent), /Fast: オン（親は オフ）$/);
  const unknown = chatRunSpec(makeChat(5, { model: null, effort: null, permission_mode: "auto" }), null, []);
  assert.ok(runSpecItems(unknown, parent).every((i) => !i.differs));
});

test("サブエージェントの札: モデルは実際に動いたもの（なければ指定）、深さは指定があればそれ、モードは起動したチャットから受け継ぐ", () => {
  const chat = makeChat(1, { model: "opus", effort: "high", permission_mode: "auto" });
  const ran = subagentRunSpec({ model: "opus", runModel: "claude-haiku-5-5-20261001", effort: "low" }, chat, CLAUDE);
  assert.deepEqual(texts(runSpecItems(ran, chatRunSpec(chat, null, CLAUDE))), ["provider=Claude Code", "model=Haiku 5.5*", "effort=Low~*", "mode=Auto mode"]);
  assert.match(runSpecTip(ran, null), /モード: Auto mode（親と同じ）/);
  const named = subagentRunSpec({ model: "haiku" }, chat, CLAUDE);
  assert.deepEqual(texts(runSpecItems(named, null)), ["provider=Claude Code", "model=Haiku 5.5", "mode=Auto mode"]);
  // 指定も、動いた記録もなければ、推測で埋めずに出さない
  const unknown = subagentRunSpec({}, chat, CLAUDE);
  assert.deepEqual(texts(runSpecItems(unknown, null)), ["provider=Claude Code", "mode=Auto mode"]);
  assert.match(runSpecTip(unknown, null), /モデル: 分からない（記録にない）\n推論の深さ: 分からない（記録にない）/);
});

const PLANNED = "（予定。送ったときの値で、まだ実際の値が届いていません）";

test("実際の深さ: 作業の深さ turn があれば、実際の値が届くまでは予定を薄く出し、届いたら実際の値（予定と違えば目立たせる）", () => {
  const chat = makeChat(1, { model: "opus", effort: "high" });
  const planned = chatRunSpec(chat, null, CLAUDE, { actual: null, planned: "high" });
  assert.deepEqual(texts(runSpecItems(planned, null)), ["provider=Claude Code", "model=Opus 5.5", "effort=High~", "mode=毎回確認"]);
  assert.match(runSpecTip(planned, null), new RegExp(`推論の深さ: High${PLANNED}`));
  const same = chatRunSpec(chat, null, CLAUDE, { actual: "high", planned: "high" });
  assert.deepEqual(texts(runSpecItems(same, null)).at(2), "effort=High");
  // 実際の値には説明を添えない
  assert.match(runSpecTip(same, null), /推論の深さ: High\n/);
  const changed = chatRunSpec(chat, null, CLAUDE, { actual: "medium", planned: "high" });
  assert.deepEqual(texts(runSpecItems(changed, null)).at(2), "effort=Medium!");
  // Kickoff の一覧にない値（Codex の minimal など）はそのまま出す
  assert.deepEqual(texts(runSpecItems(chatRunSpec(chat, null, CLAUDE, { actual: "minimal", planned: null }), null)).at(2), "effort=minimal");
});

test("実際の深さ: 予定の記録がなければ選んだ値・既定を予定とみなし、それもなければ出さない", () => {
  const chosen = chatRunSpec(makeChat(1, { model: "opus", effort: "low" }), null, CLAUDE, { actual: null, planned: null });
  assert.deepEqual(chosen.effort, { level: "low", preset: false, source: "planned" });
  const preset = chatRunSpec(makeChat(2), null, CLAUDE, { actual: null, planned: null });
  assert.deepEqual(preset.effort, { level: "high", preset: false, source: "planned" });
  assert.equal(chatRunSpec(makeChat(3), null, [], { actual: null, planned: null }).effort, null);
});

test("サブエージェントの実際の深さ: 実際の値 → 起動のときの指定 → 起動したエージェントの深さの順。指定・親の値は予定として出す", () => {
  const chat = makeChat(1, { permission_mode: "auto" });
  const effortOf = (entry: Parameters<typeof subagentRunSpec>[0]) => texts(runSpecItems(subagentRunSpec(entry, chat, CLAUDE), null)).find((t) => t.startsWith("effort="));
  assert.equal(effortOf({ runEffort: "medium", effort: "high", parentEffort: "xhigh" }), "effort=Medium!");
  assert.equal(effortOf({ runEffort: "xhigh", parentEffort: "xhigh" }), "effort=Extra high");
  assert.equal(effortOf({ effort: "low", parentEffort: "xhigh" }), "effort=Low~");
  assert.equal(effortOf({ parentEffort: "xhigh" }), "effort=Extra high~");
  assert.equal(effortOf({}), undefined);
});
