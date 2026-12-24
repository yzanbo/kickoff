import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { chatRunSpec, childCardRunSpec, parentRunSpec, runSpecItems, runSpecTip, subagentRunSpec, type RunSpecSource } from "./runSpec";
import { findModel } from "./models";

/** チャットの選択（既定は Claude・指定なし・毎回確認） */
const makeChat = (_id: number, patch: Partial<RunSpecSource> = {}): RunSpecSource => ({ provider: "claude", model: null, effort: null, permission_mode: "default", fast_mode: false, ultracode: false, ...patch });

const model = (value: string, label: string, patch: Partial<ModelOption> = {}): ModelOption => ({ value, label, description: "", efforts: ["low", "medium", "high", "xhigh", "max"], supports_auto_mode: true, supports_fast_mode: true, ...patch });

const CLAUDE = [model("opus", "Opus 5.5", { resolved_model: "claude-opus-5-5", is_default: true, default_effort: "high" }), model("haiku", "Haiku 5.5", { resolved_model: "claude-haiku-5-5" })];
const CODEX = [model("gpt-5.5", "GPT-5.5", { efforts: ["low", "medium", "high", "xhigh"], supports_fast_mode: null }), model("gpt-mini", "GPT mini", { efforts: [] })];

/** 項目の文（!: 実際の深さが予定と違う / *: 親と違う） */
const texts = (items: ReturnType<typeof runSpecItems>) => items.map((i) => `${i.key}=${i.text}${i.changed ? "!" : ""}${i.differs ? "*" : ""}`);

test("モデルを探す: 選んだ値・別名の指す ID・日付付きの ID のどれでも見つける", () => {
  assert.equal(findModel(CLAUDE, "opus")?.label, "Opus 5.5");
  assert.equal(findModel(CLAUDE, "claude-haiku-5-5")?.label, "Haiku 5.5");
  assert.equal(findModel(CLAUDE, "claude-haiku-5-5-20261001")?.label, "Haiku 5.5");
  assert.equal(findModel(CLAUDE, "claude-haiku-5-50"), undefined);
});

test("チャットのバッジ: AI → モデル → 深さ → モードの順に並べ、Fast はオンで、できる AI のときだけ出す", () => {
  const chat = makeChat(1, { model: "opus", effort: "xhigh", permission_mode: "auto", fast_mode: true });
  assert.deepEqual(texts(runSpecItems(chatRunSpec(chat, null, CLAUDE), null)), ["provider=Claude Code", "model=Opus 5.5", "effort=Extra high", "mode=Auto mode", "fast=Fast"]);
  const codex = makeChat(2, { provider: "codex", model: "gpt-5.5", effort: "medium", permission_mode: "plan", fast_mode: true });
  assert.deepEqual(texts(runSpecItems(chatRunSpec(codex, null, CODEX), null)), ["provider=Codex", "model=GPT-5.5", "effort=Medium", "mode=計画のみ", "fast=Fast"]);
  const slow = makeChat(4, { provider: "codex", model: "gpt-slow", effort: null, fast_mode: true });
  assert.equal(chatRunSpec(slow, null, [model("gpt-slow", "GPT slow", { efforts: [], supports_fast_mode: false })]).fast, false);
  const gemini = makeChat(3, { provider: "gemini", model: null, effort: null, permission_mode: "plan", fast_mode: true });
  assert.equal(texts(runSpecItems(chatRunSpec(gemini, null, []), null)).some((t) => t.startsWith("fast=")), false);
});

test("チャットのバッジ: 選んでいない（既定）ときは、実際に動いた値・一覧の既定を出して「既定」と添える。どれも分からなければ出さない", () => {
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

test("チャットのバッジ: そのモデルで選べない深さは、実際に動く深さに寄せる。深さのないモデルでは深さを出さず「分からない」とも言わない", () => {
  const max = makeChat(1, { provider: "codex", model: "gpt-5.5", effort: "max" });
  assert.deepEqual(chatRunSpec(max, null, CODEX).effort, { level: "xhigh", preset: false });
  const mini = chatRunSpec(makeChat(2, { provider: "codex", model: "gpt-mini", effort: "high" }), null, CODEX);
  assert.equal(mini.effort, null);
  assert.equal(runSpecTip(mini, null), "AI: Codex\nモデル: GPT mini\nモード: 毎回確認\nFast: オフ");
});

test("親と違う項目: 違うものだけに印を付け、乗せたときの文に親の値を添える（分からない項目は違うと言わない）", () => {
  const parent = chatRunSpec(makeChat(1, { model: "opus", effort: "high", permission_mode: "auto" }), null, CLAUDE);
  const same = chatRunSpec(makeChat(2, { model: "opus", effort: "high", permission_mode: "auto" }), null, CLAUDE);
  assert.ok(runSpecItems(same, parent).every((i) => !i.differs));
  const child = chatRunSpec(makeChat(3, { provider: "codex", model: "gpt-5.5", effort: "medium", permission_mode: "auto" }), null, CODEX);
  assert.deepEqual(texts(runSpecItems(child, parent)), ["provider=Codex*", "model=GPT-5.5*", "effort=Medium*", "mode=Auto mode"]);
  assert.equal(runSpecTip(child, parent), "AI: Codex（親は Claude Code）\nモデル: GPT-5.5（親は Opus 5.5）\n推論の深さ: Medium（親は High）\nモード: Auto mode\nFast: オフ");
  const fast = chatRunSpec(makeChat(4, { model: "opus", effort: "high", permission_mode: "auto", fast_mode: true }), null, CLAUDE);
  assert.match(runSpecTip(fast, parent), /Fast: オン（親は オフ）$/);
  const unknown = chatRunSpec(makeChat(5, { model: null, effort: null, permission_mode: "auto" }), null, []);
  assert.ok(runSpecItems(unknown, parent).every((i) => !i.differs));
});

test("サブエージェントのバッジ: モデルは実際に動いたもの（なければ指定）、モードは起動したチャットから受け継ぐ。実際の深さを知らせない AI の深さは指定があるときだけ", () => {
  const chat = makeChat(1, { model: "opus", effort: "high", permission_mode: "auto" });
  const ran = subagentRunSpec({ model: "opus", runModel: "claude-haiku-5-5-20261001", runEffort: "low", effort: "low" }, chat, CLAUDE);
  assert.deepEqual(texts(runSpecItems(ran, chatRunSpec(chat, null, CLAUDE))), ["provider=Claude Code", "model=Haiku 5.5*", "effort=Low*", "mode=Auto mode"]);
  const copilot = makeChat(2, { provider: "copilot", permission_mode: "auto" });
  assert.deepEqual(texts(runSpecItems(subagentRunSpec({ effort: "low" }, copilot, CLAUDE), null)).at(1), "effort=Low");
  assert.match(runSpecTip(subagentRunSpec({}, copilot, CLAUDE), null), /推論の深さ: 分からない（記録にない）/);
  assert.match(runSpecTip(ran, null), /モード: Auto mode（親と同じ）/);
  const named = subagentRunSpec({ model: "haiku" }, chat, CLAUDE);
  assert.deepEqual(texts(runSpecItems(named, null)), ["provider=Claude Code", "model=Haiku 5.5", "mode=Auto mode"]);
  // 指定も、動いた記録もなければ、推測で埋めずに出さない
  const unknown = subagentRunSpec({}, chat, CLAUDE);
  assert.deepEqual(texts(runSpecItems(unknown, null)), ["provider=Claude Code", "mode=Auto mode"]);
  // 実際の深さがまだ届いていないので、深さは「分からない」とも言わない
  assert.match(runSpecTip(unknown, null), /モデル: 分からない（記録にない）\nモード: Auto mode/);
});


test("実際の深さ: 作業の深さ turn があれば、実際の値が届くまでは深さを出さず（乗せたときの文にも出さない）、届いたら実際の値（予定と違えば目立たせる）", () => {
  const chat = makeChat(1, { model: "opus", effort: "high" });
  const pending = chatRunSpec(chat, null, CLAUDE, { actual: null, planned: "high" });
  assert.deepEqual(texts(runSpecItems(pending, null)), ["provider=Claude Code", "model=Opus 5.5", "mode=毎回確認"]);
  assert.doesNotMatch(runSpecTip(pending, null), /推論の深さ/);
  const same = chatRunSpec(chat, null, CLAUDE, { actual: "high", planned: "high" });
  assert.deepEqual(texts(runSpecItems(same, null)).at(2), "effort=High");
  assert.match(runSpecTip(same, null), /推論の深さ: High\n/);
  const changed = chatRunSpec(chat, null, CLAUDE, { actual: "medium", planned: "high" });
  assert.deepEqual(texts(runSpecItems(changed, null)).at(2), "effort=Medium!");
  // 予定が分からなければ、違うとは言わない
  assert.deepEqual(texts(runSpecItems(chatRunSpec(chat, null, CLAUDE, { actual: "medium", planned: null }), null)).at(2), "effort=Medium");
  // Kickoff の一覧にない値（Codex の minimal など）はそのまま出す
  assert.deepEqual(texts(runSpecItems(chatRunSpec(chat, null, CLAUDE, { actual: "minimal", planned: null }), null)).at(2), "effort=minimal");
});

test("サブエージェントの実際の深さ: 実際の値だけを出し、予定（起動のときの指定 → 起動したエージェントの深さ）と違えば目立たせる。届くまでは出さない", () => {
  const chat = makeChat(1, { permission_mode: "auto" });
  const effortOf = (entry: Parameters<typeof subagentRunSpec>[0]) => texts(runSpecItems(subagentRunSpec(entry, chat, CLAUDE), null)).find((t) => t.startsWith("effort="));
  assert.equal(effortOf({ runEffort: "medium", effort: "high", parentEffort: "xhigh" }), "effort=Medium!");
  assert.equal(effortOf({ runEffort: "xhigh", parentEffort: "xhigh" }), "effort=Extra high");
  assert.equal(effortOf({ runEffort: "xhigh", effort: "xhigh", parentEffort: "low" }), "effort=Extra high");
  assert.equal(effortOf({ effort: "low", parentEffort: "xhigh" }), undefined);
  assert.equal(effortOf({}), undefined);
});

test("子チャットカードのバッジ: CLI が適用した実行値だけを表示し、次回用の選択値や一覧の既定で補わない", () => {
  const parent = chatRunSpec(makeChat(1, { provider: "codex", model: "gpt-5.5", effort: "high", permission_mode: "auto" }), null, CODEX);
  // 前回が High で次回用に Low・別モデルを選んでも、前回の実行値が渡されている間は前回値のまま
  const childChangedNext = makeChat(2, { provider: "codex", model: "gpt-mini", effort: "low", permission_mode: "auto" });
  const kept = childCardRunSpec(childChangedNext, { model: "gpt-5.5", effort: null }, CODEX, { actual: "high", planned: "high" });
  assert.deepEqual(texts(runSpecItems(kept, parent)), ["provider=Codex", "model=GPT-5.5", "effort=High", "mode=Auto mode"]);

  // 次の作業でモデルだけ確認できた場合（深さ未確認）: 選択値 Low も親の High も補わない
  const modelOnly = childCardRunSpec(childChangedNext, { model: "gpt-5.5", effort: null }, CODEX, { actual: null, planned: "low" });
  assert.deepEqual(texts(runSpecItems(modelOnly, parent)), ["provider=Codex", "model=GPT-5.5", "mode=Auto mode"]);

  // 次の作業で深さだけ確認できた場合（モデル未確認）: 選択値も既定も補わない
  const effortOnly = childCardRunSpec(childChangedNext, null, CODEX, { actual: "low", planned: "low" });
  assert.deepEqual(texts(runSpecItems(effortOnly, parent)), ["provider=Codex", "effort=Low*", "mode=Auto mode"]);

  // 選択値しか残っていない過去の記録（実行値なし）: モデルも深さも出さず、ツールチップにも「分からない」を出す
  const selectionOnly = childCardRunSpec(makeChat(3, { provider: "claude", model: "opus", effort: "high" }), null, CLAUDE, null);
  assert.deepEqual(texts(runSpecItems(selectionOnly, null)), ["provider=Claude Code", "mode=毎回確認"]);
  assert.match(runSpecTip(selectionOnly, null), /モデル: 分からない（記録にない）\n推論の深さ: 分からない（記録にない）/);

  // 親比較（parentRunSpec）: 親の次回用設定を変更しても、親の実行値がある場合は差異表示を反転させない
  const parentNextLow = makeChat(5, { provider: "codex", model: "gpt-mini", effort: "low", permission_mode: "auto" });
  const parentRanHigh = parentRunSpec(parentNextLow, { model: "gpt-5.5", initEffort: null, effort: { actual: "high", planned: "high" } }, CODEX);
  assert.deepEqual(texts(runSpecItems(kept, parentRanHigh)), ["provider=Codex", "model=GPT-5.5", "effort=High", "mode=Auto mode"]);
  const childRanLow = childCardRunSpec(childChangedNext, { model: "gpt-5.5", effort: null }, CODEX, { actual: "low", planned: "low" });
  assert.deepEqual(texts(runSpecItems(childRanLow, parentRanHigh)), ["provider=Codex", "model=GPT-5.5", "effort=Low*", "mode=Auto mode"]);

  // 選択した深さが CLI に調整された場合は changed が付く
  const adjusted = childCardRunSpec(makeChat(4, { provider: "gemini", model: null, effort: "xhigh" }), { model: "claude-sonnet-5-5", effort: "high" }, [model("claude-sonnet-5-5", "Claude Sonnet 5.5", { efforts: ["low", "medium", "high"] })], { actual: "high", planned: "xhigh" });
  assert.deepEqual(texts(runSpecItems(adjusted, null)), ["provider=Gemini（Antigravity）", "model=Claude Sonnet 5.5", "effort=High!", "mode=毎回確認"]);
});

test("ultracode: オンで、そのモデルが対応しないと分かっていないときだけ出す（Claude 以外では出さない）。乗せたときの文も同じ", () => {
  const OLD = model("old", "Opus 4.6", { efforts: ["low"] });
  const on = makeChat(1, { model: "opus", ultracode: true });
  const last = (spec: ReturnType<typeof chatRunSpec>) => texts(runSpecItems(spec, null)).at(-1);
  assert.equal(last(chatRunSpec(on, null, CLAUDE)), "ultracode=ultracode");
  assert.equal(last(childCardRunSpec(on, { model: "opus", effort: null }, CLAUDE)), "ultracode=ultracode");
  assert.equal(chatRunSpec({ ...on, model: "old" }, null, [...CLAUDE, OLD]).ultracode, false);
  assert.equal(chatRunSpec({ ...on, model: "unlisted" }, null, CLAUDE).ultracode, true);
  assert.equal(chatRunSpec({ ...on, provider: "codex", model: "gpt-5.5" }, null, CODEX).ultracode, false);

  const off = chatRunSpec({ ...on, ultracode: false }, null, CLAUDE);
  assert.doesNotMatch(runSpecTip(off, null), /ultracode/);
  assert.match(runSpecTip(chatRunSpec(on, null, CLAUDE), null), /ultracode: オン$/);
  assert.match(runSpecTip(off, chatRunSpec(on, null, CLAUDE)), /ultracode: オフ（親は オン）$/);

  // 実行値が届くまでは、選んだモデルで見る（既定のモデルで見ない）
  assert.equal(childCardRunSpec({ ...on, model: "old" }, null, [...CLAUDE, OLD]).ultracode, false);
  assert.equal(childCardRunSpec(on, null, [...CLAUDE, OLD]).ultracode, true);
  // サブエージェントが受け継ぐかは知らされないので、親と違うとは言わない
  assert.doesNotMatch(runSpecTip(subagentRunSpec({ model: "opus" }, on, CLAUDE), chatRunSpec(on, null, CLAUDE)), /ultracode/);
});
