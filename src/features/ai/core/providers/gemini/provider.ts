import os from "node:os";
import path from "node:path";
import { PROVIDER_AUTH_MODE_LABELS, PROVIDER_LABELS } from "@shared/settings/types";
import { realPathLoose } from "@/foundation/core/system/paths";
import { AcpProvider, type AcpProviderOpts, type AcpProviderSpec } from "@/features/ai/core/providers/acp/provider";
import { PROVIDERS } from "@shared/ai/providers";

/** 確かめた Antigravity CLI（agy）の版（初期化の答え・権限の頼み・続き・作業中の送信・砂場で包んだ動きを確かめた版） */
export const TESTED_VERSION = "1.5.24";

/** API キーでないときに動かさない理由（Antigravity のログインをほかのアプリから使うのは利用規約で禁じられている） */
export const GEMINI_NEEDS_API_KEY = `${PROVIDER_LABELS.gemini} は API キーで動かします（Google のアカウントのログインで Antigravity をほかのアプリから使うのは、利用規約で禁じられているため）。設定の AI の欄でログインの仕方を「${PROVIDER_AUTH_MODE_LABELS.api_key}」にして、Gemini の API キーを置いてください`;

/**
 * 包んだ砂場の中で agy 自身が書く置き場（実体のパス）: ~/.gemini（会話の記録・計画の文書・設定・キャッシュ。agy の置き場の既定）と
 * ~/Library/Caches（Go の os.UserCacheDir）。~/Library/Application Support は Kickoff の DB もあるので入れない
 * （agy 1.5.24 の本体の文字列で、そこを指すのは Go の os.UserConfigDir と、読むだけの全体の /Library/Application Support/Antigravity/admin_settings.json だけ。
 * ログインの鍵は go-keyring が /usr/bin/security でキーチェーンに置く）
 */
function agyOwnDirs(): string[] {
  const home = os.homedir();
  return [path.join(home, ".gemini"), path.join(home, "Library", "Caches")].map(realPathLoose);
}

/**
 * Gemini を Antigravity CLI（`agy`）の ACP（`agy acp`）で、Gemini の API キーで動かす決まり。
 * サブスク（Google のアカウントのログイン）では動かさない。キーは agy の口が環境変数 GEMINI_API_KEY だけなので、起動の環境に入れ、
 * ACP の authenticate は `gemini-api-key`（agy 1.5.9 の初期化の答えで確かめた）。agy がキーを AI のコマンドの環境から外すかは、使い始める前に確かめる。
 * 起動は --process-per-session（付けると初期化の答えで http の MCP を受けると言い、AI の操作ツールを渡せる。付けないと言わない）。
 * agy の --sandbox は使わず、まるごと Kickoff の砂場（sandbox-exec）で包む（agy の砂場はネットワークも切り、包んだうえで重ねるとコマンドが全部失敗する）。
 * agy はどの権限の頼みにも allow_once と reject_once しか出さないが、覚えるのはいつも Kickoff の側にする
 */
const GEMINI_SPEC: AcpProviderSpec = {
  id: "gemini",
  label: PROVIDER_LABELS.gemini,
  command: "agy",
  installHint: PROVIDERS.gemini.installHint,
  statusDetail: "Gemini の API キーで動かします（設定の AI の欄で置く）",
  args: () => ["acp", "--process-per-session"],
  keys: { keyVars: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], apiKeyVar: "GEMINI_API_KEY" },
  sandboxOwnDirs: agyOwnDirs,
  allowOnceOnly: true,
  authMethod: (params) => (params.auth?.mode === "api_key" ? "gemini-api-key" : null),
  authProblem: (params) => (params.auth?.mode === "api_key" ? (params.auth.apiKey ? null : GEMINI_NEEDS_API_KEY) : GEMINI_NEEDS_API_KEY),
};

export const geminiProvider = (opts: AcpProviderOpts = {}) => new AcpProvider(GEMINI_SPEC, opts);
