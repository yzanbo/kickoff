import assert from "node:assert/strict";
import { test } from "vitest";
import { chatOptionsOf, pickRunOptions, resolveChatOptions } from "./chatOptions";
import { CHAT_ONLY_INITIAL, PROVIDER_BASE_CHAT_OPTIONS } from "@shared/settings/types";
import { BASE_CHAT_OPTIONS } from "@shared/settings/testing";
import { defaultsOf, type AppSettings } from "@shared/foundation/contract/settings";
import { aiSettings } from "./settings";

/** AI の設定の既定 */
const DEFAULTS = defaultsOf(aiSettings);

/** その AI のアプリの既定だけを変えた設定 */
const withDefaults = (defaults: Partial<AppSettings["provider_chat_defaults"]>) => ({ ...DEFAULTS, provider_chat_defaults: { ...DEFAULTS.provider_chat_defaults, ...defaults } });

test("チャットの選択: アプリの既定の上に、プロジェクトの既定 → 送るときの指定の順で、書いてある項目だけを重ねる", () => {
  const settings = withDefaults({ claude: { model: "opus", effort: "high", permission_mode: "default", fast_mode: true, auto_compact_tokens: null } });
  assert.deepEqual(resolveChatOptions(settings, "claude"), { ...CHAT_ONLY_INITIAL, model: "opus", effort: "high", permission_mode: "default", fast_mode: true, auto_compact_tokens: null });
  // effort の null は「指定しない（モデルの既定）」をプロジェクトで選んだ意味なので、アプリの設定より優先する
  assert.deepEqual(resolveChatOptions(settings, "claude", { claude: { model: "haiku", effort: null, permission_mode: "plan", fast_mode: false, auto_compact_tokens: null } }), {
    ...CHAT_ONLY_INITIAL,
    model: "haiku",
    effort: null,
    permission_mode: "plan",
    fast_mode: false,
    auto_compact_tokens: null,
  });
  // 書いていない項目（undefined）は、次に優先されるものに従う
  assert.deepEqual(resolveChatOptions(settings, "claude", { claude: { model: "haiku" } }, { effort: undefined, fast_mode: false, auto_compact_tokens: null }), {
    ...CHAT_ONLY_INITIAL,
    model: "haiku",
    effort: "high",
    permission_mode: "default",
    fast_mode: false,
    auto_compact_tokens: null,
  });
});

test("どこでも決めていなければ、推論の深さは指定せず、権限モードは毎回確認", () => {
  assert.deepEqual(resolveChatOptions(DEFAULTS, "claude"), { ...CHAT_ONLY_INITIAL, model: "opus", effort: null, permission_mode: "default", fast_mode: false, auto_compact_tokens: null });
});

test("Claude Code 以外の AI には、Claude Code の既定（モデルの名前など）を重ねない（メモの仕様書「0028」の G2）", () => {
  const settings = withDefaults({ claude: { model: "opus", effort: "high", permission_mode: "auto", fast_mode: true, auto_compact_tokens: null } });
  const project = { claude: { model: "sonnet", effort: "low" as const } };
  assert.deepEqual(resolveChatOptions(settings, "codex", project), BASE_CHAT_OPTIONS);
  // 送るときの指定は、どの AI でも重ねる
  assert.deepEqual(resolveChatOptions(settings, "codex", project, { model: "gpt-6-luna" }), { ...BASE_CHAT_OPTIONS, model: "gpt-6-luna" });
});

test("Claude Code のほかの AI は、アプリの既定 → プロジェクトの既定の順に、その AI の分だけを重ねる（メモの仕様書「0028」の 9 節）", () => {
  const settings = withDefaults({ codex: { model: "gpt-6-luna", effort: "low", permission_mode: "auto", fast_mode: false, auto_compact_tokens: null } });
  assert.deepEqual(resolveChatOptions(settings, "codex"), { ...CHAT_ONLY_INITIAL, model: "gpt-6-luna", effort: "low", permission_mode: "auto", fast_mode: false, auto_compact_tokens: null });
  const project = { claude: { model: "sonnet" }, codex: { effort: "high" as const } };
  assert.deepEqual(resolveChatOptions(settings, "codex", project), { ...CHAT_ONLY_INITIAL, model: "gpt-6-luna", effort: "high", permission_mode: "auto", fast_mode: false, auto_compact_tokens: null });
  // Claude Code にはほかの AI の既定を重ねない
  assert.equal(resolveChatOptions(settings, "claude", project).model, "sonnet");
  // 決めていない AI は初めの既定
  assert.deepEqual(resolveChatOptions(settings, "copilot", project), BASE_CHAT_OPTIONS);
});

test("自動圧縮の上限: アプリの既定 → プロジェクトの既定 → 作るときの指定の順で重ね（null は「既定」を選んだ意味）、渡せない AI ではいつも null", () => {
  const app = { ...PROVIDER_BASE_CHAT_OPTIONS, auto_compact_tokens: 200_000 };
  const settings = withDefaults({ codex: app, cursor: app });
  assert.equal(resolveChatOptions(settings, "codex").auto_compact_tokens, 200_000);
  assert.equal(resolveChatOptions(settings, "codex", { codex: { auto_compact_tokens: null } }).auto_compact_tokens, null);
  assert.equal(resolveChatOptions(settings, "codex", { codex: { auto_compact_tokens: null } }, { auto_compact_tokens: 300_000 }).auto_compact_tokens, 300_000);
  assert.equal(resolveChatOptions(settings, "cursor").auto_compact_tokens, null);
});

test("pickRunOptions: 作業ごとの項目だけを取り出し（自動圧縮の上限は落とす）、書いていない項目は足さない（null は「指定しない」なので残す）", () => {
  assert.deepEqual(pickRunOptions({}), {});
  assert.deepEqual(pickRunOptions({ model: null, effort: undefined }), { model: null });
  const all = { model: "opus", effort: "high", permission_mode: "plan", fast_mode: true, ultracode: true, workflow_size: "large" } as const;
  assert.deepEqual(pickRunOptions({ ...all, ...{ auto_compact_tokens: 200_000 } }), all);
});

test("ultracode と規模は、指定がなければオフと「既定」から始め、使えない AI では指定してもオフにする", () => {
  assert.deepEqual(resolveChatOptions(DEFAULTS, "claude", undefined, { ultracode: true, workflow_size: "large" }).ultracode, true);
  assert.equal(resolveChatOptions(DEFAULTS, "claude", undefined, { workflow_size: "large" }).workflow_size, "large");
  assert.deepEqual(resolveChatOptions(DEFAULTS, "codex", undefined, { ultracode: true, workflow_size: "large" }), BASE_CHAT_OPTIONS);
});

test("chatOptionsOf: チャットの行から選択だけを取り出す", () => {
  const options = { ...BASE_CHAT_OPTIONS, model: "opus", ultracode: true, workflow_size: "small" } as const;
  assert.deepEqual(chatOptionsOf({ ...options, ...{ id: 1, title: "c" } }), options);
});
