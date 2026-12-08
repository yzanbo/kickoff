import os from "node:os";
import path from "node:path";
import { asRecord } from "@shared/foundation/record";
import { PROVIDER_AUTH_MODE_LABELS, PROVIDER_LABELS } from "@shared/settings/types";
import { realPathLoose } from "@/foundation/core/system/paths";
import { AcpProvider, type AcpProviderOpts } from "@/features/ai/core/providers/acp/provider";
import type { AcpProviderSpec } from "@/features/ai/core/providers/acp/spec";
import type { SessionResponse } from "@/features/ai/core/providers/acp/protocol";
import { StdioRpcError } from "@/features/ai/core/providers/stdioRpc";
import { PROVIDERS } from "@shared/ai/providers";
import { agyPlanFileOf, agySubagentOf } from "./tools";
import { agyNotLoggedIn, agyUsageOf } from "./usage";

/** 確かめた Antigravity CLI（agy）の版（初期化の答え・権限の頼み・続き・作業中の送信・砂場で包んだ動きを確かめた版） */
export const TESTED_VERSION = "1.5.25";

/** サブスクで agy にログインしていないときの案内（状態の文と、実行が auth_required で断られたときの文） */
export const GEMINI_NOT_LOGGED_IN = `${PROVIDER_LABELS.gemini} にログインしていません。設定の「接続」の「ブラウザでログイン」で Google のアカウントにログインするか、ターミナルで agy を開いてログインしてください`;

/** ログインの仕方が API キーなのにキーがないときの理由（保存した Google のログインに黙って切り替えずに止める） */
export const GEMINI_API_KEY_MISSING = `${PROVIDER_LABELS.gemini} のログインの仕方が「${PROVIDER_AUTH_MODE_LABELS.api_key}」ですが、API キーが置かれていません。設定の「接続」で Gemini の API キーを置くか、ログインの仕方を「${PROVIDER_AUTH_MODE_LABELS.subscription}」にしてください`;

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
 * 続ける会話が agy にもうないと答えた失敗か（agy 1.5.24 で確かめた形: session/resume は -32603 "Failed to read session"、
 * session/load は -32002 "Session not found"。-32603 はほかの内部の失敗にも使われるので、文の頭まで見る）
 */
export function agySessionMissing(error: unknown): boolean {
  if (!(error instanceof StdioRpcError)) return false;
  if (error.method === "session/resume") return error.code === -32603 && /^Failed to read session\b/.test(error.message);
  if (error.method === "session/load") return error.code === -32002 && /^Session not found\b/.test(error.message);
  return false;
}

/** agy のプラン表示名（"Google AI Pro"・"Antigravity Starter Quota" など）を小文字のプランの種類（"pro"・"starter"）に整える。未知の表記はそのまま */
function normalizeAgyPlan(raw: string): string {
  const match = /^(?:Google\s+AI|Antigravity)\s+([A-Za-z]+)(?:\s+(?:Quota|Plan|Tier))?$/i.exec(raw);
  return match ? match[1].toLowerCase() : raw;
}

/** session/new の答えのプランの名前（agy 1.5.24 で確かめた形: _meta.antigravity.tier.name。なければ null） */
export function agyPlanOf(session: SessionResponse): string | null {
  const name = asRecord(asRecord(session._meta?.antigravity).tier).name;
  const trimmed = typeof name === "string" ? name.trim() : "";
  return trimmed ? normalizeAgyPlan(trimmed) : null;
}

/** システムプロンプトに足す文の agy 独自の渡し方（_meta.antigravity.systemPrompt.append。append の欄がないと agy は黙って捨てる） */
const agySystemPrompt = (text: string) => ({ antigravity: { systemPrompt: { append: text } } });

/**
 * Gemini を Antigravity CLI（`agy`）の ACP（`agy acp`）で動かす決まり。Google の規約で許された形（改変しない agy を ACP で包む）で、
 * サブスク（agy 自身の Google のログイン）と API キーの両方で動かす。
 * サブスク: ログインは agy 自身が受ける（設定の「接続」の「ブラウザでログイン」= ACP の authenticate の `oauth-personal`。agy が自分でブラウザを開き、
 * 資格情報をキーチェーンに置く。Kickoff は読まない・持たない）。起動の環境から API キーを外し、authenticate は呼ばない（agy が保存したログインを使う）。
 * ログインしているかは、会話を開いて auth_required（-32000）で断られるかで見分ける（acp/auth.ts）。
 * API キー: キーは agy の渡し方が環境変数 GEMINI_API_KEY だけなので、起動の環境に入れ、ACP の authenticate は `gemini-api-key`（agy 1.5.24 の初期化の答えで確かめた）。
 * キーがない・agy がその方法を出さないときは止める（agy は API キーの方法でキーがないと保存した Google のログインに切り替えるため）。
 * agy がキーを AI のコマンドの環境から外すかは、使い始める前に確かめる。
 * 起動は --process-per-session（付けると初期化の答えで http の MCP を受けると言い、AI の操作ツールを渡せる。付けないと言わない）。
 * agy の --sandbox は使わず、まるごと Kickoff の砂場（sandbox-exec）で包む（agy の砂場はネットワークも切り、包んだうえで重ねるとコマンドが全部失敗する）。
 * agy はどの権限の頼みにも allow_once と reject_once しか出さないが、覚えるのはいつも Kickoff の側にする。
 * 作業中に次の指示を送ると、agy はいまの作業を end_turn で区切り、同じ会話で両方に答える（agy 1.5.24 で確かめた）ので、伝えた発言はすぐ送る。
 * モデルと考える深さは設定の選択肢（model・thought_level の low〜xhigh）で選び、/ のコマンドは available_commands_update で届く（agy 1.5.24 で確かめた）。
 * サブエージェント（invoke_subagent）と計画モードの計画の文書は、Claude Code の Agent・ExitPlanMode の形で出す（tools.ts）。
 * プランの使用枠は公式のコマンド agy usage --json（会話を使わず枠も減らない。1 回 約 5 秒。agy 1.5.24 で確かめた）で読む（usage.ts）。
 * 動いている agy acp から枠を読むメソッドはない（usage_update は文脈の量）。
 * session/fork は会話を丸ごと写す（時点は指せない。agy 1.5.24 で確かめた。agy の中の時点を指す分岐は ACP に出ていない）
 */
const GEMINI_SPEC: AcpProviderSpec = {
  id: "gemini",
  label: PROVIDER_LABELS.gemini,
  command: "agy",
  installHint: PROVIDERS.gemini.installHint,
  statusDetail: "Google のアカウントでログイン済み",
  args: () => ["acp", "--process-per-session"],
  keys: { keyVars: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], apiKeyVar: "GEMINI_API_KEY" },
  apiKeyAuthRequired: true,
  // ログインと確かめは --process-per-session を付けない（会話のための働き手を起こさずに、1 つのプロセスで答えさせる）
  login: { methodId: "oauth-personal", args: ["acp"], notLoggedIn: GEMINI_NOT_LOGGED_IN, planOf: agyPlanOf },
  sandboxOwnDirs: agyOwnDirs,
  updates: "agy",
  models: true,
  commands: true,
  allowOnceOnly: true,
  steer: true,
  systemPromptMeta: agySystemPrompt,
  sessionMissing: agySessionMissing,
  subagentOf: agySubagentOf,
  planFileOf: agyPlanFileOf,
  sessionFork: "whole",
  usage: {
    args: ["usage", "--json"],
    // 1 回 約 5 秒（裏の仕組みを起動して Google に何度か問い合わせる）。重い Mac でも待てるだけ待ち、止まったものは待ち続けない
    timeoutMs: 20_000,
    read: agyUsageOf,
    notLoggedIn: agyNotLoggedIn,
    apiKeyMessage: "API キーで使っているため、プランの使用枠はありません。API キーを作ったプロジェクトの Google AI Studio で確認してください。",
  },
  authMethod: (params) => (params.auth?.mode === "api_key" ? "gemini-api-key" : null),
  authProblem: (params) => (params.auth?.mode === "api_key" && !params.auth.apiKey ? GEMINI_API_KEY_MISSING : null),
};

export const geminiProvider = (opts: AcpProviderOpts = {}) => new AcpProvider(GEMINI_SPEC, opts);
