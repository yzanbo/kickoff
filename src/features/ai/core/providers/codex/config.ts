import { randomUUID } from "node:crypto";
import { effortWithin } from "@shared/ai/effort";
import path from "node:path";
import type { EffortLevel } from "@shared/settings/types";
import type { ToolEndpoint } from "@/foundation/core/aiTools/host";
import { isInside } from "@/foundation/core/system/paths";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { launchEnv } from "@/features/ai/core/providers/shared/process";
import { gitProtectedOf, protectedPlacesOf, type ProtectedPlaces } from "@/features/ai/core/providers/shared/protectedPlaces";
import { HOOK_TOKEN_ENV, HOOK_URL_ENV, hookConfig } from "./hooks";
import { BUILTIN_PERMISSIONS, SPECIAL_PATHS, type FileSystemAccess, type JsonValue, type PermissionProfileConfig, type TextInput, type ThreadOverrides, type ThreadResponse } from "./protocol";
import { APPROVAL_WAIT_S } from "@/features/ai/core/providers/shared/turnLifecycle";

/**
 * 実行の指定を Codex の app-server の形にする（純粋関数）。
 * 利用者の ~/.codex/config.toml はそのまま読ませ（Claude Code の settingSources と同じ考え）、Kickoff が決めるものだけを上書きする
 */

/** MCP のツールの待ち時間（秒。承認を待つツールのため長く。Claude Code の MCP_TOOL_TIMEOUT と同じ 7 日） */
export const CODEX_MCP_TOOL_TIMEOUT_S = APPROVAL_WAIT_S;

/**
 * Kickoff の推論の深さ → Codex の reasoning effort（名前は同じ。null は指定しない）。そのモデルが持たない深さ（persistent のないモデルの persistent など）は、
 * 持つ中で寄せる（effortWithin。画面のバッジと同じ）。modelEfforts はモデルの一覧のそのモデルの supportedReasoningEfforts（分からなければ空 = そのまま）
 */
export function codexEffort(effort: EffortLevel | null, modelEfforts: readonly string[]): string | null {
  return effort === null ? null : effortWithin(effort, modelEfforts);
}

/**
 * AI の操作ツール（コアの MCP サーバー）を、config.toml の mcp_servers.<名前> の上書きにする。鍵は見出し（http_headers）で JSON-RPC の中で渡し、
 * 起動の引数・環境変数には載せない。聞かずに使わせるツールは approval_mode を approve、ほかは Auto mode なら approve・それ以外は prompt（聞く）
 */
export function mcpServerOverrides(tools: ToolEndpoint[], permissionMode: ProviderTurnParams["permissionMode"]): Record<string, JsonValue> {
  const entries = tools.map((t): [string, JsonValue] => [
    `mcp_servers.${t.name}`,
    {
      url: t.url,
      http_headers: { ...t.headers },
      tool_timeout_sec: CODEX_MCP_TOOL_TIMEOUT_S,
      default_tools_approval_mode: permissionMode === "auto" ? "approve" : "prompt",
      tools: Object.fromEntries(t.autoAllow.map((name) => [name, { approval_mode: "approve" }])),
    },
  ]);
  return Object.fromEntries(entries);
}

/**
 * 作業場所の MCP サーバーを止める上書き（tables: リポジトリの .codex/config.toml から写した、止める MCP の表。projectMcps.ts の stoppedServerTables）。
 * 表を写さずに enabled = false だけを渡すと、Codex が上書きの層だけで表を確かめて失敗するので、表ごと渡す
 */
export function stoppedMcpOverrides(tables: Record<string, Record<string, JsonValue>>): Record<string, JsonValue> {
  return Object.fromEntries(Object.entries(tables).map(([name, table]) => [`mcp_servers.${name}`, { ...table, enabled: false }]));
}

/**
 * 作業フォルダの信頼を毎回こちらから伝える上書き（伝えないと Codex が利用者の config.toml に「信頼済みのプロジェクト」の欄を書き足し続ける）。
 * Kickoff はリポジトリに AI の設定の置き場（.codex など）があれば、利用者が信頼したプロジェクトでだけ AI を動かすので、いつも信頼する
 * （リポジトリの .codex/ も読む。まだ答えていない・使わないにした MCP は stoppedMcpOverrides で止める）。パスに「.」が入っても区切らないよう入れ子で渡す
 */
export const trustedFolder = (cwd: string): Record<string, JsonValue> => ({ projects: { [cwd]: { trust_level: "trusted" } } });

/** 計画のツールを有効にする上書き（Codex の既定では切れているため有効にし、利用者の頼みに応じて update_plan を使えるようにする） */
const PLAN_TOOL_OVERRIDE: Record<string, JsonValue> = { "tools.update_plan.enabled": true };

/**
 * 会話を写す thread/fork の上書き。写すときも新しいスレッドが作業場所の設定を読み、MCP サーバーを起動するので、作業と同じく止める MCP を止め
 * （stoppedTables）、作業フォルダの信頼と計画のツールの有効化を伝える
 */
export function forkConfig(cwd: string, stoppedTables: Record<string, Record<string, JsonValue>>): Record<string, JsonValue> {
  return { ...stoppedMcpOverrides(stoppedTables), ...trustedFolder(cwd), ...PLAN_TOOL_OVERRIDE };
}

/**
 * 書けるフォルダ（Bash の砂場の一覧。作業場所は Codex が自分で入れる）。一時フォルダを外すとき（tempDirOf）は、書かせないフォルダを中に持つもの
 * （砂場の一覧に入っている /private/tmp・$TMPDIR の実体）も渡さない（:slash_tmp を外しても、書けるフォルダに名前で渡せば書ける）
 */
function writableRootsOf(params: ProviderTurnParams): string[] {
  const dirs = params.sandbox?.writableDirs ?? [];
  if (tempDirOf(params) === null) return dirs;
  const denied = params.sandbox?.readOnlyDirs ?? [];
  return dirs.filter((dir) => !denied.some((d) => isInside(dir, d)));
}

/**
 * 一時フォルダ（/tmp と app-server の $TMPDIR）を書ける場所から外すか。一時フォルダの中に書かせないフォルダ（共通のチャットから見た、
 * 一時フォルダに置いた利用者のプロジェクト）があるときは一時フォルダごと外す（書かせないフォルダは read でも止めるが、二重にしておく）。
 * 外すとコマンドの一時ファイル（zsh のヒアドキュメント・mktemp -t など）が書けなくなるので、置き場 commandTempDir を TMPDIR・TMPPREFIX で渡す（shellEnvSet）。
 * いつも外すとふつうの置き場所のプロジェクトでも一時フォルダを使うコマンド（引数なしの mktemp は TMPDIR を見ない）が止まるので、要るときだけにする
 */
const tempDirOf = (params: ProviderTurnParams): string | null => params.sandbox?.commandTempDir ?? null;

/**
 * Kickoff が実行ごとに作る権限プロファイルの名前（[permissions.<名前>]。利用者の config.toml は書き換えず、スレッドの上書きで渡す）。
 * 名前は実行ごとに推し量れないものにする: Codex は設定の層を深く重ね、プロジェクトの層（リポジトリの .codex/config.toml）から permissions を外さないので、
 * 決まった名前だとリポジトリが同じ名前の [permissions.<名前>.filesystem] を書いて Kickoff のプロファイルに外のフォルダの write を混ぜられる。
 * 名前を知らなければ混ぜられない（: で始まる名前は Codex が組み込みに取っておき、利用者・プロジェクトは定められない）
 */
export const newCodexProfileName = (): string => `kickoff-${randomUUID()}`;

/**
 * 書けるフォルダの直下で読むだけにする場所のうち、AI の設定の置き場（shared/protectedPlaces.ts。.agents・.codex も入る）のほかのもの
 * （古い指定の workspace-write が書けるフォルダごとに付けていた .git・.aws。extends では付かないので足す）
 */
const CODEX_OWN_SUBDIRS = [".git", ".aws"];

/**
 * 書くと次の会話から（git のフックは git を動かしたときに）砂場の外で動く設定になりうる、守る場所（権限プロファイルで読むだけにした場所と同じ）:
 * 作業場所と書けるフォルダの直下の 3 つの AI の設定の置き場と .git・.aws、書ける .git のフックと設定（Claude Code のサブエージェントのワークツリーは外す）。
 * ここへのファイルの変更は権限モードによらず聞く（protectedWrites.ts）。計画モードはもともと書かせないので空。
 * 利用者が砂場なしを選んだら（:danger-full-access。シェルからも書ける）単独の Codex と同じく聞かないので空
 */
export function codexProtectedPlaces(params: ProviderTurnParams): ProtectedPlaces {
  if (params.permissionMode === "plan" || params.sandboxOff) return { paths: [], except: [] };
  const roots = [params.cwd, ...writableRootsOf(params)];
  const places = protectedPlacesOf(roots);
  return { paths: [...new Set([...roots.flatMap((root) => CODEX_OWN_SUBDIRS.map((sub) => path.join(root, sub))), ...places.paths])], except: places.except };
}

/**
 * 権限プロファイルのファイルの扱い。後に書いたものが同じ場所の前の扱いを上書きする順に並べる:
 * 書けるフォルダの直下の AI の設定の置き場と .git・.aws（read）→ 書けるフォルダ（write。共有の .git が入っていれば作業場所の .git も書ける = いまと同じ。
 * サブエージェントのワークツリー（.claude/worktrees）も、.claude より深いので書ける）
 * → 書ける .git の中のフックと設定（read）→ 書かせないフォルダ（read。書けるフォルダの中でも深い指定が勝つ）→ 一時フォルダを外す（read）→ Kickoff の保存先（deny）とその中の例外（read・write。
 * 深い指定が浅い deny に勝つので戻せる）→ AI に見せないノート（deny。読みも止める。保存先の中でも例外より深いので勝つ）。
 * 計画モードは書く場所を足さず（:read-only）、deny と保存先の中の例外（read）だけ。ネットワークは絞らない（Kickoff の決まり）
 */
export function codexFilesystem(params: ProviderTurnParams): Record<string, FileSystemAccess> {
  const entries: Record<string, FileSystemAccess> = {};
  if (params.permissionMode !== "plan") {
    const writable = writableRootsOf(params);
    const roots = [params.cwd, ...writable];
    for (const root of roots) for (const sub of CODEX_OWN_SUBDIRS) entries[path.join(root, sub)] = "read";
    for (const place of protectedPlacesOf(roots, { git: false }).paths) entries[place] = "read";
    for (const dir of writable) entries[dir] = "write";
    for (const place of gitProtectedOf(writable)) entries[place] = "read";
    for (const dir of params.sandbox?.readOnlyDirs ?? []) entries[dir] = "read";
    if (tempDirOf(params) !== null) Object.assign(entries, { [SPECIAL_PATHS.slashTmp]: "read", [SPECIAL_PATHS.tmpdir]: "read" });
  }
  // Kickoff の保存先は丸ごと止め、中の例外は深い指定で戻す（上で決めた扱いがあればそのまま。計画モードは読むだけ）
  const store = params.sandbox?.store ?? null;
  if (store) {
    entries[store.dir] = "deny";
    for (const dir of store.readable) entries[dir] ??= "read";
    for (const dir of store.writable) entries[dir] ??= params.permissionMode === "plan" ? "read" : "write";
  }
  for (const dir of params.sandbox?.deniedReadDirs ?? []) entries[dir] = "deny";
  return entries;
}

/**
 * Bash とファイルの変更の砂場（Codex の Seatbelt）に使う権限プロファイルの名前と、それを定める config の上書き（default_permissions も同じ名前にして、
 * フックの信頼を聞く一時のスレッドにも効かせる）。計画モードは読むだけ、利用者が砂場なしを選んだら組み込みの :danger-full-access（計画モードは読むだけのまま）
 */
export function codexPermissions(params: ProviderTurnParams, profileName: string): { profile: string; config: Record<string, JsonValue> } {
  const plan = params.permissionMode === "plan";
  if (params.sandboxOff && !plan) return { profile: BUILTIN_PERMISSIONS.dangerFullAccess, config: { default_permissions: BUILTIN_PERMISSIONS.dangerFullAccess } };
  const profile: PermissionProfileConfig = {
    extends: plan ? BUILTIN_PERMISSIONS.readOnly : BUILTIN_PERMISSIONS.workspace,
    network: { enabled: true },
    filesystem: codexFilesystem(params),
  };
  return { profile: profileName, config: { default_permissions: profileName, [`permissions.${profileName}`]: profile } };
}

/** Kickoff の砂場（権限プロファイル）が効かなかったときの文 */
export const PERMISSIONS_INACTIVE =
  "Codex に Kickoff の砂場（権限プロファイル）を有効にできなかったので、AI に見せないノートを守れないまま動かしません。codex-cli を最新にするか、Codex の管理者の設定（allowed_permission_profiles など）を確かめてもう一度試してください";

/** 開いたスレッドで、頼んだ Kickoff の砂場が効いているか（砂場なしは守りを弱める向きではないので見ない。応答に欄がない古い codex は効いていない扱い） */
export function permissionsActive(requested: string | null | undefined, opened: Pick<ThreadResponse, "activePermissionProfile">): boolean {
  if (!requested || requested === BUILTIN_PERMISSIONS.dangerFullAccess) return true;
  return opened.activePermissionProfile?.id === requested;
}

/**
 * Kickoff が AI のコマンドに渡すつもりの環境変数のうち、Codex の既定（shell_environment_policy）が名前（KEY・SECRET・TOKEN を含む）でコマンドから外すもの。
 * プロジェクトで選んだ GitHub のアカウントのトークン（turn.ts が params.env に入れる）は AI の gh・git に届ける約束なので、set で明示して渡す
 */
const DELIVERED_SECRET_VARS = ["GH_TOKEN", "GH_ENTERPRISE_TOKEN"];

function shellEnvSet(params: ProviderTurnParams): Record<string, string> {
  const tempDir = tempDirOf(params);
  return {
    ...Object.fromEntries(DELIVERED_SECRET_VARS.flatMap((name) => (params.env?.[name] ? [[name, params.env[name]]] : []))),
    // 一時フォルダを書ける場所から外したときのコマンドの一時ファイルの置き場（TMPPREFIX は zsh のヒアドキュメント。既定は /tmp/zsh で TMPDIR を見ない）
    ...(tempDir !== null ? { TMPDIR: tempDir, TMPPREFIX: path.join(tempDir, "zsh") } : {}),
  };
}

/**
 * 承認の決まり。on-request = ふだんのコマンド・ファイルの変更は砂場の中で聞かずに流し、砂場から出るときだけ聞く。
 * 守りと権限モードは PreToolUse のフック（hooks.ts・preToolUse.ts）で当てる。前の untrusted は、承認したコマンドを砂場の外で動かし、
 * Codex ももう対応しない（非推奨）ため使わない
 */
export const CODEX_APPROVAL_POLICY = "on-request" as const;

/**
 * 承認の頼みの回し先。いつも user（Kickoff）にする: 設定の approvals_reviewer はプロジェクトの層（リポジトリの .codex/config.toml）からも書け、
 * auto_review にされると砂場から出る頼み・書ける場所の外への変更・MCP の承認が Codex の審査のサブエージェントで決まり、Kickoff の守り（approvals.ts）に来ない。
 * スレッドとターンの引数はどの設定の層より勝つ
 */
export const CODEX_APPROVALS_REVIEWER = "user" as const;

/** AI のコマンドの環境から外す変数（フックの URL と鍵。フックには app-server の環境から届く） */
const HIDDEN_FROM_COMMANDS = [HOOK_URL_ENV, HOOK_TOKEN_ENV];

/**
 * thread/start・thread/resume の上書き。承認は on-request、守りは PreToolUse のフック（フックを信頼した覚えは turn.ts が足す）、砂場は権限プロファイル（codexPermissions）。
 * システムプロンプトに足す文は developer_instructions（Codex の既定の指示は残す）。API キーで動かすときは、子プロセスから鍵の環境変数を外す既定を強める。
 * profileName は実行ごとの newCodexProfileName（フックの信頼を聞く一時のスレッドと本物のスレッド・ターンで同じ名前を使う）。
 * stoppedTables は止める作業場所の MCP の表（フックの信頼を聞く一時のスレッドでも起動させない）
 */
export function threadOverrides(params: ProviderTurnParams, profileName: string, stoppedTables: Record<string, Record<string, JsonValue>> = {}): ThreadOverrides {
  const apiKey = params.auth?.mode === "api_key";
  const envSet = shellEnvSet(params);
  const permissions = codexPermissions(params, profileName);
  return {
    model: params.model,
    cwd: params.cwd,
    approvalPolicy: CODEX_APPROVAL_POLICY,
    approvalsReviewer: CODEX_APPROVALS_REVIEWER,
    permissions: permissions.profile,
    developerInstructions: params.systemPrompt || null,
    config: {
      ...mcpServerOverrides(params.tools ?? [], params.permissionMode),
      ...stoppedMcpOverrides(stoppedTables),
      ...hookConfig(),
      ...permissions.config,
      "shell_environment_policy.exclude": HIDDEN_FROM_COMMANDS,
      ...trustedFolder(params.cwd),
      ...PLAN_TOOL_OVERRIDE,
      // 自動圧縮の上限（モデルの上限の 90% を超える値は Codex が収めるので、そのまま渡す）
      ...(params.autoCompactTokens !== null ? { model_auto_compact_token_limit: params.autoCompactTokens } : {}),
      ...(apiKey ? { "shell_environment_policy.ignore_default_excludes": false } : {}),
      ...(Object.keys(envSet).length > 0 ? { "shell_environment_policy.set": envSet } : {}),
    },
  };
}

/** 指示（指示に添える文脈があれば先に別の塊で） */
export function turnInput(params: Pick<ProviderTurnParams, "prompt" | "turnContext">): TextInput[] {
  const text = (value: string): TextInput => ({ type: "text", text: value, text_elements: [] });
  return [...(params.turnContext ? [text(params.turnContext)] : []), text(params.prompt)];
}

/** API キー・トークンの環境変数（サブスクで動かすときは外し、使った分の支払いにしない） */
const CODEX_KEY_VARS = ["CODEX_API_KEY", "OPENAI_API_KEY", "CODEX_ACCESS_TOKEN"];

/**
 * app-server の起動の引数と環境変数。
 * Kickoff のチャットでは Codex 自身のメモリを切る（-c features.memories=false。起動の 4 か所すべてここを通る）。
 * サブスク: Codex のログイン（~/.codex の資格情報）のまま。鍵の環境変数は外す。
 * API キー: CODEX_API_KEY で渡し、forced_login_method="api" で API キーのログインにする。account/login/start の apiKey は使わない
 * （Codex の資格情報の置き場（~/.codex/auth.json）を書き換え、利用者のサブスクのログインを消すため）。鍵の入る変数は、Codex の既定（shell_environment_policy）が
 * コマンドの環境から外す（threadOverrides でその既定を強める）。本物で効くかは使い始める前に確かめる
 */
export function appServerLaunch(
  base: Record<string, string | undefined>,
  params: Pick<ProviderTurnParams, "env" | "auth">,
  hook?: { url: string; token: string },
): { args: string[]; env: Record<string, string | undefined> } {
  const apiKey = params.auth?.mode === "api_key" && params.auth.apiKey ? params.auth.apiKey : null;
  // フックの URL と鍵（PreToolUse のフックが app-server の環境から読む。AI のコマンドからは外す = threadOverrides）
  const env = launchEnv(base, params.env, {
    drop: [...CODEX_KEY_VARS, HOOK_URL_ENV, HOOK_TOKEN_ENV],
    set: { ...(hook ? { [HOOK_URL_ENV]: hook.url, [HOOK_TOKEN_ENV]: hook.token } : {}), ...(apiKey ? { CODEX_API_KEY: apiKey } : {}) },
  });
  const args = ["app-server", "-c", "features.memories=false", ...(apiKey ? ["-c", 'forced_login_method="api"'] : [])];
  return { args, env };
}
