import assert from "node:assert/strict";
import { test } from "vitest";
import type { ModelOption } from "@shared/ai/types";
import { CHAT_ONLY_INITIAL, type ChatOptions } from "@shared/settings/types";
import { fallbackModel, fitChatOptions, initialChatOptions, nextChatOptions, nextChatStart, sameChatOptions, syncedInitialOptions } from "./chatOptionsRules";

const m = (value: string, label: string, more: Partial<ModelOption> = {}): ModelOption => ({ value, label, description: "", efforts: [], supports_auto_mode: true, supports_fast_mode: false, ...more });

test("一覧にないモデル（ほかの AI のモデル・null）は、その AI の既定のモデルにする。一覧が届くまでと Claude Code は直さない（メモの仕様書「0028」の 9 節）", () => {
  const codex = [m("gpt-6.1-sol", "GPT-6.1 Sol"), m("gpt-6-luna", "GPT-6 Luna", { is_default: true })];
  assert.equal(fallbackModel(codex, "opus", "codex"), "gpt-6-luna");
  assert.equal(fallbackModel(codex, null, "codex"), "gpt-6-luna");
  assert.equal(fallbackModel(codex, "gpt-6.1-sol", "codex"), "gpt-6.1-sol");
  // 既定の印がなければ null（その AI の既定）
  assert.equal(fallbackModel([m("gpt-6.1-sol", "GPT-6.1 Sol")], "opus", "codex"), null);
  assert.equal(fallbackModel([], "opus", "codex"), "opus");
  assert.equal(fallbackModel([m("opus", "Opus 5.5")], "claude-opus-4-1", "claude"), "claude-opus-4-1");
});

test("initialChatOptions: 初めては既定が届く前に選んだモデルを残し、プロジェクトを替えたらすべて、AI だけを替えたらモデル・深さ・自動圧縮の上限だけ当て直し、同じ先なら当てない", () => {
  const defaults: ChatOptions = { model: "opus", effort: "high", permission_mode: "acceptEdits", fast_mode: true, ...CHAT_ONLY_INITIAL, auto_compact_tokens: 300_000 };
  const picked: ChatOptions = { model: "fable", effort: null, permission_mode: "default", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null };
  const alpha = { target: 1, provider: "claude" } as const;
  assert.deepEqual(initialChatOptions(picked, defaults, null, alpha), { ...defaults, model: "fable" });
  assert.deepEqual(initialChatOptions({ ...picked, model: null }, defaults, null, alpha), defaults);
  assert.deepEqual(initialChatOptions(picked, defaults, alpha, { target: 2, provider: "claude" }), defaults);
  assert.deepEqual(initialChatOptions(picked, defaults, alpha, { target: 1, provider: "codex" }), { ...picked, model: "opus", effort: "high", auto_compact_tokens: 300_000 });
  assert.equal(initialChatOptions(picked, defaults, alpha, alpha), null);
});

test("nextChatStart: 同じ欄で続けて作る次のチャットは、ultracode と規模だけをオフに戻す", () => {
  const picked: ChatOptions = { model: "opus", effort: "high", permission_mode: "acceptEdits", fast_mode: true, ultracode: true, workflow_size: "large", auto_compact_tokens: 300_000 };
  assert.deepEqual(nextChatStart(picked), { ...picked, ultracode: false, workflow_size: null });
});

test("fitChatOptions: モデルが対応していない深さ・Auto mode・ファストモードを外し、合っていれば同じ物を返す。モデルが分からなければ外さない", () => {
  const models = [m("haiku", "Haiku 5", { efforts: ["low"], supports_auto_mode: false, supports_fast_mode: false }), m("opus", "Opus 5.5", { efforts: ["low", "high"], supports_fast_mode: true })];
  const options: ChatOptions = { model: "haiku", effort: "high", permission_mode: "auto", fast_mode: true, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null };
  assert.deepEqual(fitChatOptions(options, models, "claude"), { model: "haiku", effort: null, permission_mode: "default", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null });
  const fine: ChatOptions = { model: "opus", effort: "high", permission_mode: "auto", fast_mode: true, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null };
  assert.equal(fitChatOptions(fine, models, "claude"), fine);
  // 一覧の外のモデル（Claude Code はそのまま通す）・一覧が届く前は、ほかを外さない
  const unknown: ChatOptions = { ...options, model: "claude-opus-4-1" };
  assert.equal(fitChatOptions(unknown, models, "claude"), unknown);
  assert.equal(fitChatOptions(options, [], "codex"), options);
  // ほかの AI のモデルは、その AI の既定のモデルにしてから合わせる
  const codex = [m("gpt-6-luna", "GPT-6 Luna", { is_default: true, efforts: ["low"], supports_auto_mode: true })];
  assert.deepEqual(fitChatOptions(options, codex, "codex"), { model: "gpt-6-luna", effort: null, permission_mode: "auto", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null });
  // ファストモード非対応 AI（Gemini・Copilot・Cursor）はモデル一覧の前後を問わず fast_mode を外す
  assert.deepEqual(fitChatOptions({ ...fine, model: null }, [], "gemini"), { model: null, effort: "high", permission_mode: "auto", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null });
  assert.deepEqual(fitChatOptions({ ...fine, model: "gpt" }, [m("gpt", "GPT", { efforts: ["high"], supports_fast_mode: true })], "copilot"), { model: "gpt", effort: "high", permission_mode: "auto", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null });
  assert.deepEqual(fitChatOptions({ ...fine, model: null }, [], "cursor"), { model: null, effort: "high", permission_mode: "auto", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null });
});

test("fitChatOptions: 自動圧縮の上限は、ほかを直しても残し、渡せない AI（Cursor）では外す", () => {
  const options: ChatOptions = { model: null, effort: null, permission_mode: "default", fast_mode: true, ...CHAT_ONLY_INITIAL, auto_compact_tokens: 200_000 };
  assert.deepEqual(fitChatOptions(options, [], "gemini"), { ...options, fast_mode: false });
  assert.equal(fitChatOptions(options, [], "codex"), options);
  assert.equal(fitChatOptions(options, [], "cursor").auto_compact_tokens, null);
});

test("sameChatOptions & syncedInitialOptions: AI または作業ごとの項目のいずれかが変化したときだけ新しい初期値を返し、同値の再描画は上書きしない", () => {
  const base: ChatOptions = { model: "sonnet", effort: "medium", permission_mode: "default", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null };
  const prev = { provider: "claude" as const, options: base };
  assert.equal(sameChatOptions(base, { ...base }), true);
  assert.equal(syncedInitialOptions(prev, { provider: "claude", options: { ...base } }), null);

  assert.deepEqual(syncedInitialOptions(prev, { provider: "claude", options: { ...base, model: "opus" } }), { ...base, model: "opus" });
  assert.deepEqual(syncedInitialOptions(prev, { provider: "claude", options: { ...base, effort: "high" } }), { ...base, effort: "high" });
  assert.deepEqual(syncedInitialOptions(prev, { provider: "claude", options: { ...base, permission_mode: "acceptEdits" } }), { ...base, permission_mode: "acceptEdits" });
  assert.deepEqual(syncedInitialOptions(prev, { provider: "claude", options: { ...base, fast_mode: true } }), { ...base, fast_mode: true });
  assert.deepEqual(syncedInitialOptions(prev, { provider: "codex", options: { ...base } }), base);
  // 自動圧縮の上限だけが変わって届いても（メーターですぐ保存した）、送る前の編集を消さない
  assert.equal(syncedInitialOptions(prev, { provider: "claude", options: { ...base, auto_compact_tokens: 200_000 } }), null);
});

test("nextChatOptions: 受け取った値が変わったら、その値をモデルに合わせて 1 回で選択にし、前の選択を合わせ直した値で上書きしない。変わらなければ編集を残す", () => {
  const claude = [m("opus", "Opus", { efforts: ["low", "high"], supports_fast_mode: true }), m("sonnet", "Sonnet", { efforts: ["low"] })];
  const codex = [m("gpt-6.1-sol", "GPT-6.1 Sol", { efforts: ["medium"] }), m("gpt-6-luna", "GPT-6 Luna", { is_default: true, efforts: ["medium"] })];
  const gemini = [m("gemini-3", "Gemini 3", { efforts: ["medium"] })];
  const onClaude: ChatOptions = { model: "opus", effort: "high", permission_mode: "acceptEdits", fast_mode: true, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null };
  const synced = { provider: "claude" as const, options: onClaude };

  // AI を替えた: 新しい AI で受け取った値（モデル・深さ）にする。前の AI のモデル・深さ・権限モードは残さない
  const toCodex = { provider: "codex" as const, options: { model: "gpt-6.1-sol", effort: "medium" as const, permission_mode: "default" as const, fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null } };
  assert.deepEqual(nextChatOptions(onClaude, synced, toCodex, codex, "codex"), { picked: toCodex.options, received: toCodex });

  // ファストモード非対応の AI へ替えた: 受け取った値のファストモードがオンでも外し、ほかは受け取った値のまま
  const toGemini = { provider: "gemini" as const, options: { model: "gemini-3", effort: "medium" as const, permission_mode: "default" as const, fast_mode: true, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null } };
  assert.deepEqual(nextChatOptions(onClaude, synced, toGemini, gemini, "gemini"), { picked: { ...toGemini.options, fast_mode: false }, received: toGemini });

  // 編集中に無関係な更新（同じ AI と作業ごとの項目）が来た: 送る前の編集を残し、覚え直さない（合っていれば同じ物）
  const edited: ChatOptions = { ...onClaude, effort: "low" };
  const same = nextChatOptions(edited, synced, { provider: "claude", options: { ...onClaude } }, claude, "claude");
  assert.equal(same.picked, edited);
  assert.equal(same.received, null);

  // 初めて受け取った・新しいチャット（受け取った値なし）: 受け取った値か、いまの選択をモデルに合わせる
  assert.deepEqual(nextChatOptions(edited, null, synced, claude, "claude"), { picked: onClaude, received: synced });
  assert.deepEqual(nextChatOptions({ ...onClaude, model: "sonnet" }, null, null, claude, "claude"), { picked: { ...onClaude, model: "sonnet", effort: null, fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null }, received: null });
});

test("ultracode と規模: 対応していないモデルに替えても残し、使えない AI ではオフに戻す。ほかの画面で変わったら追従する", () => {
  const models = [m("haiku", "Haiku 4.5", { efforts: ["low"] }), m("opus", "Opus 5.5", { efforts: ["low", "xhigh"] })];
  const on: ChatOptions = { model: "haiku", effort: null, permission_mode: "default", fast_mode: false, ultracode: true, workflow_size: "large", auto_compact_tokens: null };
  assert.equal(fitChatOptions(on, models, "claude"), on);
  assert.deepEqual(fitChatOptions({ ...on, model: null }, [], "codex"), { ...on, model: null, ...CHAT_ONLY_INITIAL });

  const off = { ...on, ...CHAT_ONLY_INITIAL };
  const prev = { provider: "claude" as const, options: off };
  assert.deepEqual(syncedInitialOptions(prev, { provider: "claude", options: { ...off, ultracode: true } }), { ...off, ultracode: true });
  assert.deepEqual(syncedInitialOptions(prev, { provider: "claude", options: { ...off, workflow_size: "small" } }), { ...off, workflow_size: "small" });
});

test("ultracode と規模: 新しいチャットで AI かプロジェクトを替えたら、オンにしていてもオフに戻す", () => {
  const defaults: ChatOptions = { model: "opus", effort: null, permission_mode: "default", fast_mode: false, ...CHAT_ONLY_INITIAL, auto_compact_tokens: null };
  const on: ChatOptions = { ...defaults, ultracode: true, workflow_size: "small" };
  const from = { target: 1, provider: "claude" } as const;
  assert.deepEqual(initialChatOptions(on, defaults, from, { target: 2, provider: "claude" }), defaults);
  assert.deepEqual(initialChatOptions(on, defaults, from, { target: 1, provider: "codex" }), defaults);
  assert.equal(initialChatOptions(on, defaults, from, from), null);
});
