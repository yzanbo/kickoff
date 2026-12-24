import { test } from "vitest";
import assert from "node:assert/strict";
import { PROVIDER_IDS, PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { PROVIDERS, earlyToolAnswerMs, providerCan, providerShortName, type ProviderCapability } from "./providers";

const pick = <K extends keyof (typeof PROVIDERS)["claude"]>(key: K) => Object.fromEntries(PROVIDER_IDS.map((id) => [id, PROVIDERS[id][key]]));
const can = (capability: ProviderCapability) => PROVIDER_IDS.filter((id: ProviderId) => providerCan(id, capability));

test("AI ごとの表は、前の別々の表と同じ値（名前・CLI・チップの色と短い名前・入れ方）", () => {
  assert.deepEqual(Object.keys(PROVIDERS), [...PROVIDER_IDS]);
  assert.deepEqual(pick("label"), PROVIDER_LABELS);
  // 前のプロジェクトの設定の AI（PROVIDER_CLI）と対応予定の AI の起動の名前
  assert.deepEqual(pick("cli"), { claude: "claude", codex: "codex", copilot: "copilot", cursor: "agent", gemini: "agy" });
  // 前のチャットの AI のチップ（PROVIDER_HUES・CHIP_SHORT_NAMES）とアイコン（Claude だけ印）
  assert.deepEqual(pick("hue"), { claude: 20, codex: 160, copilot: 280, cursor: 210, gemini: 45 });
  assert.deepEqual(pick("short"), { claude: "Claude", codex: null, copilot: "Copilot", cursor: null, gemini: "Gemini" });
  assert.deepEqual(Object.fromEntries(PROVIDER_IDS.map((id) => [id, providerShortName(id)])), {
    claude: "Claude",
    codex: "Codex",
    copilot: "Copilot",
    cursor: "Cursor",
    gemini: "Gemini",
  });
  assert.deepEqual(pick("mark"), { claude: "claude", codex: "letter", copilot: "letter", cursor: "letter", gemini: "letter" });
  assert.equal(PROVIDERS.codex.installHint, "codex CLI が見つかりません（brew install codex）");
});

test("「できる・できない」は前の AI の名前の分かれ道と同じ", () => {
  // 砂場の診断（turn.ts・runner.ts の claude・codex の if）
  for (const capability of ["sandbox_diagnostics", "pay_as_you_go"] as const) assert.deepEqual(can(capability), ["claude", "codex"]);
  // AI を替えて続ける（Gemini は続ける会話がなければ新しい会話で引き継ぐ）
  assert.deepEqual(can("switch"), ["claude", "codex", "gemini"]);
  // 作業場所を移しても同じ会話を続けられる（Claude は写し、Codex は続きに作業フォルダを渡す。Gemini の続きは元の作業フォルダのまま動く）
  assert.deepEqual(can("workplace_resume"), ["claude", "codex"]);
  // 砂場のオフ（Gemini は Kickoff の砂場で包まずに起動する）
  assert.deepEqual(can("sandbox_off"), ["claude", "codex", "gemini"]);
  // 画面の if（一覧の外のモデル・推論の深さの既定は Claude）
  for (const capability of ["any_model", "effort_default"] as const) assert.deepEqual(can(capability), ["claude"]);
  // ファストモード（Claude は追加の使用枠、Codex は速さの区分 priority）
  assert.deepEqual(can("fast_mode"), ["claude", "codex"]);
  // ultracode（ワークフローは Claude Code の機能）
  assert.deepEqual(can("ultracode"), ["claude"]);
  // プランの使用枠を 1 分ごとに読む（Claude は送らないセッション・Codex は account/rateLimits/read・Gemini は agy usage --json）。上限のあとの支払いがクレジットなのは Codex（Claude は追加の使用枠）
  assert.deepEqual(can("plan_usage"), ["claude", "codex", "gemini"]);
  assert.deepEqual(can("credits"), ["codex"]);
  // システムプロンプトの言い方（Claude Code のツールの名前を出すのは Claude だけ・コマンドもファイルのツールも包んだ砂場の中で動くのは Gemini だけ）
  assert.deepEqual(can("claude_code_tools"), ["claude"]);
  assert.deepEqual(can("wrapped_sandbox"), ["gemini"]);
  // 自動の圧縮の前に圧縮前指示を挟む（PreCompact のフックを持つのは Claude だけ。ほかは手での圧縮の前だけ）
  assert.deepEqual(can("auto_pre_compact"), ["claude"]);
  // 自動圧縮の上限（Cursor は、しきい値がサーバー側で決まっていて渡せない）
  assert.deepEqual(can("auto_compact_window").sort(), ["claude", "codex", "copilot", "gemini"]);
  // 計画の承認のカード（Claude は ExitPlanMode、Cursor は cursor/create_plan）。Gemini は計画の文書と「この計画で進める」
  assert.deepEqual(can("plan_approval"), ["claude", "cursor"]);
  // ブラウザでのログイン（Codex は ChatGPT、Gemini は agy 自身の Google のログイン）。初めての注意は規約が変わったばかりの Gemini だけ
  assert.deepEqual(can("login"), ["codex", "gemini"]);
  assert.deepEqual(PROVIDER_IDS.filter((id) => PROVIDERS[id].loginNotice !== null), ["gemini"]);
});

test("つながったかを確かめる先は AI ごと（Codex は OpenAI の API、Gemini は agy が話す Google の API、ほかはまだ Anthropic の API）", () => {
  assert.equal(PROVIDERS.claude.reachability, "https://api.anthropic.com/");
  assert.equal(PROVIDERS.codex.reachability, "https://api.openai.com/");
  assert.equal(PROVIDERS.gemini.reachability, "https://cloudcode-pa.googleapis.com/");
});

test("AI の操作ツールの待ち時間の上限は Gemini（agy は 3 分で切る）だけで、その 2/3 で先に答える。Claude・Codex は先に答えない", () => {
  assert.deepEqual(pick("mcpToolTimeoutMs"), { claude: null, codex: null, copilot: null, cursor: null, gemini: 180_000 });
  assert.deepEqual(PROVIDER_IDS.map(earlyToolAnswerMs), [null, null, 120_000, null, null]);
});
