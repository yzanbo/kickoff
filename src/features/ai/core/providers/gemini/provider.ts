import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asRecord } from "@shared/foundation/record";
import { PROVIDER_AUTH_MODE_LABELS, PROVIDER_LABELS } from "@shared/settings/types";
import { realPathLoose } from "@/foundation/core/system/paths";
import { AcpProvider, type AcpProviderOpts } from "@/features/ai/core/providers/acp/provider";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import type { AcpProviderSpec } from "@/features/ai/core/providers/acp/spec";
import type { SessionResponse } from "@/features/ai/core/providers/acp/protocol";
import { StdioRpcError } from "@/features/ai/core/providers/stdioRpc";
import { PROVIDERS } from "@shared/ai/providers";
import { agyForeignToolCallId, agyPlanFileOf, agySubagentOf, agyTodosOf } from "./tools";
import { agySessionExists } from "./sessionFiles";
import { agySessionRemoval } from "./removal";
import { agyDataDir, createAgySubagentTracker } from "./subagents";
import { agyNotLoggedIn, agyUsageOf } from "./usage";
import { agySavedRulesProblem } from "./rules";

/** 確かめた Antigravity CLI（agy）の版（初期化の答え・権限の頼み・続き・作業中の送信・砂場で包んだ動きを確かめた版） */
export const TESTED_VERSION = "1.6.1";

/** サブスクで agy にログインしていないときの案内（状態の文と、実行が auth_required で断られたときの文） */
export const GEMINI_NOT_LOGGED_IN = `${PROVIDER_LABELS.gemini} にログインしていません。設定の「接続」の「ブラウザでログイン」で Google のアカウントにログインするか、ターミナルで agy を開いてログインしてください`;

/** ログインの仕方が API キーなのにキーがないときの理由（保存した Google のログインに黙って切り替えずに止める） */
export const GEMINI_API_KEY_MISSING = `${PROVIDER_LABELS.gemini} のログインの仕方が「${PROVIDER_AUTH_MODE_LABELS.api_key}」ですが、API キーが置かれていません。設定の「接続」で Gemini の API キーを置くか、ログインの仕方を「${PROVIDER_AUTH_MODE_LABELS.subscription}」にしてください`;

/**
 * 包んだ砂場の中で agy 自身が書く置き場（実体のパス）: ~/.gemini（会話の記録・計画の文書・設定・キャッシュ。agy の置き場の既定。中の設定は agyOwnConfig で止める）と
 * ~/Library/Caches（Go の os.UserCacheDir）。~/Library/Application Support は Kickoff の DB もあるので入れない
 * （agy 1.5.24 の本体の文字列で、そこを指すのは Go の os.UserConfigDir と、読むだけの全体の /Library/Application Support/Antigravity/admin_settings.json だけ。
 * ログインの鍵は go-keyring が /usr/bin/security でキーチェーンに置く）
 */
function agyOwnDirs(): string[] {
  const home = os.homedir();
  return [path.join(home, ".gemini"), path.join(home, "Library", "Caches")].map(realPathLoose);
}

/** その場所と、シンボリックリンクならその実体（砂場はリンクの置き換えをリンクの場所で、中身の書き込みを実体で止めるので、両方を止める） */
const linkAndTarget = (p: string) => [path.join(realPathLoose(path.dirname(p)), path.basename(p)), realPathLoose(p)];

/**
 * agy の置き場の中でも、包んだ砂場で書かせない agy の設定（実体のパス）: CLI の settings.json（権限の規則 permissions・toolPermission など）・
 * skills（移行済みでも直接読む）・rules・hooks.json（未移行時に config へ移す）、~/.gemini 直下の全体のルール・スキル（GEMINI.md・AGENTS.md・skills）、
 * ~/.gemini/config（全体で共有する設定 config.json・プロジェクトごとの権限の規則 projects/・フック hooks.json・MCP mcp_config.json・プラグイン・サイドカーなど）。
 * agy acp は権限の規則を合わせて当て、allow に合う呼び出しや toolPermission の always-proceed は権限の頼みを出さずに動かすので、
 * AI が書くと次の会話から Kickoff の守りを通らない。ACP の会話では agy はどれにも書かない（agy 1.6.1 で確かめた）。
 * まだない場所は止めない（agy が初めて動くときに作る。上のフォルダの作り直しを止めると作れなくなるため。ふつうは Kickoff のログインの確かめなど、包まない起動で先に作られる）
 */
const AGY_CLI_PROTECTED = ["settings.json", "skills", "rules", "hooks.json"] as const;
/** ~/.gemini 直下で砂場から書かせない全体のルール・スキル */
const AGY_ROOT_PROTECTED = ["GEMINI.md", "AGENTS.md", "skills"] as const;

function agyOwnConfig(): string[] {
  const gemini = path.join(os.homedir(), ".gemini");
  const cliDir = path.join(gemini, "antigravity-cli");
  const config = path.join(gemini, "config");
  // settings.json・skills・rules・hooks.json はまだなくても、CLI の置き場があれば作らせない。直下のルール・スキルも ~/.gemini があれば守る
  const places = [
    ...(fs.existsSync(cliDir) ? AGY_CLI_PROTECTED.map((name) => path.join(cliDir, name)) : []),
    ...(fs.existsSync(config) ? [config] : []),
    ...(fs.existsSync(gemini) ? AGY_ROOT_PROTECTED.map((name) => path.join(gemini, name)) : []),
  ];
  return [...new Set(places.flatMap(linkAndTarget))];
}

/**
 * 続ける・写す会話が agy にもうないと答えた失敗か（agy 1.5.24 で確かめた形: session/resume は -32603 "Failed to read session"、
 * session/load は -32002 "Session not found"。session/fork は 1.5.32 で session/load と同じ形。-32603 はほかの内部の失敗にも使われるので、文の頭まで見る）
 */
export function agySessionMissing(error: unknown): boolean {
  if (!(error instanceof StdioRpcError)) return false;
  if (error.method === "session/resume") return error.code === -32603 && /^Failed to read session\b/.test(error.message);
  if (error.method === "session/load" || error.method === "session/fork") return error.code === -32002 && /^Session not found\b/.test(error.message);
  return false;
}

/**
 * agy が利用上限で答えられないときの知らせ（あれば「⚠」を外した文。答えなら null）。agy 1.5.31 で確かめた形: session/prompt は stopReason: end_turn で終わり、
 * 文は agent_message_chunk の 1 行「⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 123h20m40s.」。
 * 答えに「⚠」で始めて quota reached を言う 1 行は来ないので、この形だけを見分ける（ほかの「⚠」の文は答えのまま）
 */
export function agyAskFailure(answer: string): string | null {
  const match = /^⚠️?\s*([^\n]*\bquota reached\b[^\n]*)$/i.exec(answer.trim());
  return match ? match[1].trim() : null;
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

/**
 * agy の自動圧縮の上限の渡し方（環境変数。トークン数）。モデルの上限以上の値を agy が収めるかは確かめていないので、
 * 分かっている上限に収めて渡す（分からない初めの作業では、選んだ値のまま）
 */
function agyCompactEnv({ autoCompactTokens, knownContextWindow }: Pick<ProviderTurnParams, "autoCompactTokens" | "knownContextWindow">): Record<string, string> {
  if (autoCompactTokens === null) return {};
  return { AGY_CLI_AUTO_COMPACT_OVERRIDE: String(Math.min(autoCompactTokens, knownContextWindow ?? autoCompactTokens)) };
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
 * agy 1.5.30 の Lazy MCP は acp/toolCall.ts が call_mcp_tool の入力を展開する。acp/permissions.ts はコアに autoAllow を適用し、
 * 外部の呼び出しには権限モードを当てる（kind が execute でも計画モードのコマンド向けの自動許可は適用しない）。
 * agy の --sandbox は使わず、まるごと Kickoff の砂場（sandbox-exec）で包む（agy の砂場はネットワークも切り、包んだうえで重ねるとコマンドが全部失敗する）。
 * 包んだ砂場は agy の置き場（~/.gemini）に書かせるが、その中の権限の規則・フックなどの agy の設定は書かせない（agyOwnConfig）。
 * 利用者が agy に保存した許可の規則（allow・聞かない toolPermission）があれば始めず（rules.ts）、見落とした規則で頼みなしに動いたら止める（acp/unasked.ts）。
 * agy はどの権限の頼みにも allow_once と reject_once しか出さないが、覚えるのはいつも Kickoff の側にする。
 * 作業中に次の指示を送ると、agy はいまの作業を end_turn で区切り、同じ会話で両方に答える（agy 1.5.24 で確かめた）ので、伝えた発言はすぐ送る。
 * モデルと考える深さは設定の選択肢（model・thought_level の low〜xhigh）で選び、/ のコマンドは available_commands_update で届く（agy 1.5.24 で確かめた）。
 * サブエージェント（invoke_subagent）と計画モードの計画の文書は、Claude Code の Agent・ExitPlanMode の形で出す（tools.ts）。
 * プランの使用枠は公式のコマンド agy usage --json（会話を使わず枠も減らない。1 回 約 5 秒。agy 1.5.24 で確かめた）で読む（usage.ts）。
 * agy acp の /usage は会話の使用状況と枠を文章で返す。使用状況の画面は会話を開かず構造化された値を読むので agy usage --json を使う。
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
  turnEnv: agyCompactEnv,
  apiKeyAuthRequired: true,
  // ログインと確かめは --process-per-session を付けない（会話のための働き手を起こさずに、1 つのプロセスで答えさせる）
  login: { methodId: "oauth-personal", args: ["acp"], notLoggedIn: GEMINI_NOT_LOGGED_IN, planOf: agyPlanOf },
  sandboxOwnDirs: agyOwnDirs,
  sandboxOwnConfig: agyOwnConfig,
  savedRulesProblem: agySavedRulesProblem,
  // agy は自分の置き場（計画の文書・会話の記録）と一時フォルダ（Go の os.TempDir = $TMPDIR か /tmp）の中の編集は頼みを出さない
  unaskedExemptDirs: (env) => [...agyOwnDirs(), realPathLoose(env.TMPDIR || "/tmp")],
  askFailure: agyAskFailure,
  updates: "agy",
  models: true,
  commands: true,
  localCommands: new Map([["/usage", "1.5.31"]]),
  allowOnceOnly: true,
  steer: true,
  systemPromptMeta: agySystemPrompt,
  sessionMissing: agySessionMissing,
  sessionExists: (sessionId, env) => agySessionExists(agyDataDir(env), sessionId),
  parseForeignToolCallId: agyForeignToolCallId,
  subagentOf: agySubagentOf,
  createSubagentTracker: ({ sessionId, env, knownModels, mcpServers, resumed, cb, toolState, onLinked }) =>
    createAgySubagentTracker({ sessionId, agyDir: agyDataDir(env), knownModels, mcpServers, resumed, cb, toolState, onLinked }),
  planFileOf: agyPlanFileOf,
  todosOf: agyTodosOf,
  sessionFork: "whole",
  sessionRemoval: (deps) => agySessionRemoval({ ...deps, agyDir: agyDataDir(deps.env) }),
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
