import os from "node:os";
import path from "node:path";
import type { ModelOption, ProviderCliStatus, SlashCommandOption } from "@shared/ai/types";
import type { ProviderId } from "@shared/settings/types";
import type { ProviderUsage } from "@shared/ai/usage";
import { errorMessage } from "@shared/foundation/errors";
import { findExecutable } from "@/foundation/core/system/exec";
import { realPathOrSelf } from "@/foundation/core/system/paths";
import { spawnStdio, type StdioRpc, type StdioSpawn } from "@/features/ai/core/providers/stdioRpc";
import type { ProviderAuth } from "@/features/ai/core/providers/keys";
import type { AgentProvider, ProviderCallbacks, ProviderLogin, ProviderTurnParams, ProviderTurnResult } from "@/features/ai/core/providers/types";
import { probeAcpLogin, startAcpLogin, type AcpAuthDeps } from "./auth";
import { acpEnv } from "./config";
import { AcpLoginState } from "./loginState";
import type { AvailableCommand, ContentBlock, RequestPermissionRequest, SessionNotification, SessionResponse } from "./protocol";
import { AcpCatalog, type CatalogProbe } from "./catalog";
import { authRequired, openAgent, runAcpTurn, type AcpAgentSpec, type AgentLaunch } from "./turn";
import { SANDBOX_EXEC, seatbeltArgs, seatbeltPolicy, seatbeltProfile, type SeatbeltPolicy } from "./sandbox";
import { cliVersion } from "@/features/ai/core/providers/shared/process";
import { CliUpdateCheck } from "@/features/ai/core/providers/shared/cliUpdate";
import { parseCliVersion, type UpdatableCli } from "@shared/ai/cliUpdates";
import { withTimeout } from "@shared/foundation/time";
import { ASK_TIMEOUT_MS } from "@/features/ai/core/providers/shared/turnLifecycle";
import { readAcpUsage, type AcpUsageDeps, type AcpUsageSpec } from "./usage";
import { copyAcpSession } from "./fork";

export interface AcpProviderOpts {
  /** エージェントの起動（テストは偽物。省けば PATH の CLI） */
  spawn?: StdioSpawn;
  /** エージェントに渡す環境変数の元（省けば process.env） */
  env?: Record<string, string | undefined>;
  /** 1 回だけ聞くとき（名前・要約など。実行の外）のログインの仕方（設定の API キー。省けばサブスク） */
  authFor?: () => Promise<ProviderAuth>;
  /** 砂場で包むときの sandbox-exec（null = 起こせない。省けば OS のもの。テストの偽物の起動では、あるものとして引数だけ作る） */
  sandboxExec?: string | null;
  /** 入れた CLI の新しい版の確かめ（テストは差し替える。省けば spec.updates の CLI だけ、入れ方の聞く先に 1 日 1 回聞く） */
  updates?: CliUpdateCheck;
  /** 使用枠のコマンドの実行（テストは偽物。省けば runCommand） */
  runCommand?: AcpUsageDeps["run"];
}

/** CLI ごとに決めるもの（ACP の決まりのほか） */
export interface AcpProviderSpec extends AcpAgentSpec {
  /** CLI のコマンド名 */
  command: string;
  /** 入っていないときの案内 */
  installHint: string;
  /** 状態の説明（入っているとき。Kickoff から始めるログイン（login）があれば、ログインしているときの説明で、後ろに答えたプランの名前を添える） */
  statusDetail: string;
  /**
   * まるごと Kickoff の砂場（sandbox-exec）で包んで起動するときの、CLI 自身が書く置き場（実体のパス）。省けば包まない。
   * 包むのは実行に砂場の一覧（params.sandbox）があり、チャットで砂場なしを選んでいないときだけ
   */
  sandboxOwnDirs?(): string[];
  /** 新しい版を知らせる CLI（@shared/ai/cliUpdates の名前。設定の「接続」に最新の版と上げるコマンドを出す。省けば知らせない） */
  updates?: UpdatableCli;
  /** 会話を開いた答えの設定の選択肢（model・thought_level）から、チャット欄のモデルの一覧を作る（acp/catalog.ts） */
  models?: boolean;
  /** 届いた / のコマンド（available_commands_update）を候補に出す。compact があれば手での圧縮をそのコマンドで頼む */
  commands?: boolean;
  /** プランの使用枠を読むコマンド（会話を使わない公式のコマンド。acp/usage.ts。省けば読まない） */
  usage?: AcpUsageSpec;
  /**
   * 会話を写す session/fork の写し方。whole = 丸ごと写す（時点は指せない。copySession になり、chat は会話の最後の時点からだけ使う）。
   * ACP が時点を指す分岐を出したら、時点の印を足して fork（時点まで）を持たせる。省けば写さない（chat は会話の記録で引き継ぐ）
   */
  sessionFork?: "whole";
}

/** 確かめの会話で / のコマンドの知らせを待つ長さ（会話を開いた直後に届く。届かなければ設定の選択肢だけで答える） */
const CATALOG_COMMANDS_WAIT_MS = 3000;

/** 砂場で包む CLI なのに砂場を起こせないときの理由（砂場なしでは流さない） */
export const SANDBOX_UNAVAILABLE = "Kickoff の砂場（macOS の sandbox-exec）を起こせないので、砂場なしでは動かさずに止めました";

/**
 * ACP（Agent Client Protocol）のエージェントを動かす共通のプロバイダー。
 * Cursor（`agent acp`）と Gemini（Antigravity CLI の `agy acp`）が、CLI ごとの違い（AcpProviderSpec）だけを決めて使う。
 * 会話 = ACP のセッション（Kickoff のセッション ID = ACP の sessionId）。時点を指す分岐は ACP にメソッドがないので持たず、丸ごと写す（spec.sessionFork）だけ。使用枠は ACP の外の CLI のコマンドで読む（spec.usage の CLI だけ）。
 * モデルの一覧と / のコマンドは、ACP に聞くメソッドがないので届いたものを覚えて出す（spec.models・spec.commands の CLI だけ。acp/catalog.ts）。
 * Kickoff から始めるログイン（spec.login）がある CLI は、ブラウザでのログイン（login）を持ち、状態はログインしているかを CLI に聞いて見分ける（acp/auth.ts・loginState.ts）。
 * Gemini はいつもこれを使い、Cursor は本物のアカウントで確かめるまで画面では「対応予定」のまま（createProviders が開発用の環境変数のときだけこれを使う）
 */
export class AcpProvider implements AgentProvider {
  readonly implemented = true;
  readonly id: ProviderId;
  readonly label: string;
  private readonly executable: string | null;
  private readonly spawnFor: (command: string) => StdioSpawn;
  private readonly sandboxExec: string | null;
  private readonly baseEnv: Record<string, string | undefined>;
  /** サブスクのログインの様子の覚え（Kickoff から始めるログインがない CLI は null = いつもログイン済み） */
  private readonly loginState: AcpLoginState | null;
  private readonly updates: CliUpdateCheck | null;
  /** 届いたモデルの一覧とコマンドの覚え（どちらも出さない CLI は null） */
  private readonly catalog: AcpCatalog | null;
  readonly login?: () => Promise<ProviderLogin>;
  readonly models?: () => Promise<ModelOption[]>;
  readonly commands?: (cwd: string) => Promise<SlashCommandOption[]>;
  readonly usage?: () => Promise<ProviderUsage>;
  readonly copySession?: (sessionId: string, cwd: string) => Promise<string>;

  constructor(
    private readonly spec: AcpProviderSpec,
    private readonly opts: AcpProviderOpts = {},
  ) {
    this.id = spec.id;
    this.label = spec.label;
    this.executable = opts.spawn ? spec.command : findExecutable([spec.command]);
    const fake = opts.spawn;
    this.spawnFor = fake ? () => fake : spawnStdio;
    this.sandboxExec = opts.sandboxExec !== undefined ? opts.sandboxExec : fake ? SANDBOX_EXEC : findExecutable([path.basename(SANDBOX_EXEC)], [path.dirname(SANDBOX_EXEC)]);
    this.baseEnv = opts.env ?? process.env;
    this.loginState = spec.login ? new AcpLoginState(() => probeAcpLogin(this.authDeps())) : null;
    this.updates = opts.updates ?? (spec.updates ? new CliUpdateCheck(spec.updates) : null);
    const catalog = spec.models || spec.commands ? new AcpCatalog(() => this.probeCatalog()) : null;
    this.catalog = catalog;
    if (catalog && spec.models) this.models = () => catalog.models();
    if (catalog && spec.commands) this.commands = (cwd) => catalog.commands(cwd);
    const usage = spec.usage;
    if (usage) this.usage = () => this.readUsage(usage);
    const fork = { executable: this.executable, spawnFor: this.spawnFor, spec, baseEnv: this.baseEnv, authFor: opts.authFor, loginFailure: this.loginFailure.bind(this) };
    if (spec.sessionFork === "whole") this.copySession = (sessionId, cwd) => copyAcpSession(fork, sessionId, cwd);
    if (spec.login) {
      this.login = async () => {
        const login = await startAcpLogin(this.authDeps());
        void login.completed.then(() => this.loginState?.note(true), () => {});
        return login;
      };
    }
  }

  /** ログインとログインの確かめの起動（砂場で包まない。CLI がキーチェーンに書き、ブラウザを開くため） */
  private authDeps(): AcpAuthDeps {
    const login = this.spec.login;
    if (!this.executable || !login) throw new Error(this.spec.installHint);
    return { spawn: this.spawnFor(this.executable), spec: { ...this.spec, login }, baseEnv: this.baseEnv, seen: (session) => this.catalog?.noteConfig(session.configOptions) };
  }

  /** プランの使用枠を読む（API キーを外した環境で。ログインしていないと分かっていれば CLI を起動しない） */
  private readUsage(usage: AcpUsageSpec): Promise<ProviderUsage> {
    const state = this.loginState;
    return readAcpUsage({
      id: this.id,
      label: this.label,
      executable: this.executable,
      installHint: this.spec.installHint,
      notLoggedIn: this.spec.login?.notLoggedIn ?? `${this.label} にログインしていません`,
      spec: usage,
      env: acpEnv(this.baseEnv, {}, this.spec.keys),
      auth: this.opts.authFor,
      login: () => state?.current() ?? Promise.resolve(null),
      noteLogin: (loggedIn) => state?.note(loggedIn),
      run: this.opts.runCommand,
    });
  }

  /** サブスクでログインが要ると断られたら、覚えを直してログインの案内の失敗にする（ほかの失敗・API キーのときはそのまま） */
  private loginFailure(error: unknown, params: Pick<ProviderTurnParams, "auth">): unknown {
    if (params.auth?.mode === "api_key" || !this.spec.login || !authRequired(error)) return error;
    this.loginState?.note(false);
    return new Error(this.spec.login.notLoggedIn);
  }

  /**
   * 実行の起動: 砂場で包む CLI で、実行に砂場の一覧があり砂場なしを選んでいなければ sandbox-exec で包む（CLI 自身の砂場は使わない。重ねるとコマンドが全部失敗する）。
   * 包む CLI は実体のパス（Homebrew の起動の包みなら、自分で上げる仕組みを切る包みのスクリプト）で起動する。起こせなければ理由を返す
   */
  private launchFor(executable: string, params: ProviderTurnParams): { launch: AgentLaunch; sandbox: SeatbeltPolicy | null } | { error: string } {
    const args = this.spec.args(params);
    const ownDirs = this.spec.sandboxOwnDirs;
    if (!ownDirs || !params.sandbox || params.sandboxOff) return { launch: { spawn: this.spawnFor(executable), args }, sandbox: null };
    if (!this.sandboxExec) return { error: SANDBOX_UNAVAILABLE };
    try {
      const sandbox = seatbeltPolicy(params.sandbox, { ownDirs: ownDirs(), planMode: params.permissionMode === "plan" });
      const real = this.opts.spawn ? executable : realPathOrSelf(executable);
      return { launch: { spawn: this.spawnFor(this.sandboxExec), args: seatbeltArgs(seatbeltProfile(sandbox), real, args) }, sandbox };
    } catch (e) {
      return { error: `${SANDBOX_UNAVAILABLE}（${errorMessage(e)}）` };
    }
  }

  async status(): Promise<ProviderCliStatus> {
    const base = { id: this.id, label: this.label, implemented: true };
    if (!this.executable) return { ...base, installed: false, logged_in: false, detail: this.spec.installHint };
    const version = this.opts.spawn ? null : await cliVersion(this.executable);
    // 新しい版は、ログインの様子と並べて聞く（聞けなくても状態は出す）
    const [update, known] = await Promise.all([
      this.updates && version ? this.updates.of(this.executable, parseCliVersion(version)).catch(() => null) : null,
      this.loginState?.current() ?? null,
    ]);
    const installed = { ...base, installed: true, version, ...(this.updates ? { update } : {}) };
    if (!known || !this.spec.login) return { ...installed, logged_in: true, detail: this.spec.statusDetail };
    if ("error" in known) return { ...installed, logged_in: false, detail: `ログイン状態を取得できませんでした: ${known.error}` };
    if (!known.loggedIn) return { ...installed, logged_in: false, detail: this.spec.login.notLoggedIn };
    return { ...installed, logged_in: true, detail: `${this.spec.statusDetail}${known.plan ? `（${known.plan}）` : ""}` };
  }

  run(params: ProviderTurnParams, callbacks: ProviderCallbacks, signal: AbortSignal): Promise<ProviderTurnResult> {
    if (!this.executable) return Promise.resolve({ status: "failed", sessionId: params.resumeSessionId, error: this.spec.installHint });
    const launched = this.launchFor(this.executable, params);
    if ("error" in launched) return Promise.resolve({ status: "failed", sessionId: params.resumeSessionId, error: launched.error });
    const state = this.loginState;
    return runAcpTurn(
      { ...launched, spec: this.spec, baseEnv: this.baseEnv, loginSeen: state ? (loggedIn, plan) => state.note(loggedIn, plan) : undefined, ...(this.catalog ? { catalog: this.catalog } : {}) },
      params,
      callbacks,
      signal,
    );
  }

  /**
   * ツールを使わずに 1 回だけ聞く: 一時フォルダの新しい会話で、返答の文を返す。
   * ACP にはモデルの段（light / standard）を選ぶメソッドがないので、エージェントの既定のモデルで聞く
   */
  async ask(prompt: string): Promise<string> {
    let text = "";
    await this.tempSession(
      (update) => {
        if (update.sessionUpdate !== "agent_message_chunk") return;
        const c = (update as { content: ContentBlock }).content;
        if (c.type === "text" && typeof c.text === "string") text += c.text;
      },
      (rpc, sessionId) => withTimeout(rpc.request("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] }), ASK_TIMEOUT_MS, `${this.label} が時間内に答えませんでした`),
    );
    return text.trim();
  }

  /**
   * モデルの一覧とコマンドがまだ届いていないときの確かめ: 一時フォルダで会話を開き、設定の選択肢と、続けて届く / のコマンドを待って閉じる
   * （コマンドの知らせは会話を開いた直後に届く。届かなければ待つのをやめて、設定の選択肢だけで答える）
   */
  private probeCatalog(): Promise<CatalogProbe> {
    let commands: AvailableCommand[] | null = null;
    let arrived!: () => void;
    const commandsArrived = new Promise<void>((resolve) => (arrived = resolve));
    return this.tempSession(
      (update) => {
        const list = update.sessionUpdate === "available_commands_update" ? (update as { availableCommands?: unknown }).availableCommands : null;
        if (!Array.isArray(list)) return;
        commands = list;
        arrived();
      },
      async (_rpc, _sessionId, session) => {
        await withTimeout(commandsArrived, CATALOG_COMMANDS_WAIT_MS, "").catch(() => {});
        return { configOptions: session.configOptions ?? [], commands };
      },
    );
  }

  /**
   * 一時フォルダ（作業場所の決まりのファイルを読ませない）の新しい会話で用事を済ませる。権限の頼みはすべて断る。
   * 終わったら会話を消す（消すメソッドがなければ閉じる。CLI の会話の記録に残りうる）。開いた答えはログインの様子とモデルの一覧にも使う
   */
  private async tempSession<T>(onUpdate: (update: SessionNotification["update"]) => void, use: (rpc: StdioRpc, sessionId: string, session: SessionResponse) => Promise<T>): Promise<T> {
    if (!this.executable) throw new Error(this.spec.installHint);
    const auth: Pick<ProviderTurnParams, "auth"> = this.opts.authFor ? { auth: await this.opts.authFor() } : {};
    const problem = this.spec.authProblem?.(auth);
    if (problem) throw new Error(problem);
    const cwd = os.tmpdir();
    let sessionId: string | null = null;
    const { rpc, init } = await openAgent(
      { launch: { spawn: this.spawnFor(this.executable), args: this.spec.args(auth) }, spec: this.spec },
      {
        env: acpEnv(this.baseEnv, auth, this.spec.keys),
        cwd,
        params: auth,
        // 会話は 1 つだけなので、会話を開いた答えより先に届いた知らせ（ID がまだ分からない）も受ける
        onNotification: (method, raw) => {
          const p = raw as SessionNotification;
          if (method === "session/update" && (sessionId === null || p.sessionId === sessionId)) onUpdate(p.update);
        },
        onServerRequest: async (method, raw) => {
          if (method !== "session/request_permission") throw new Error(`Kickoff は ${method} に答えません`);
          const reject = (raw as RequestPermissionRequest).options.find((o) => o.kind.startsWith("reject"));
          return reject ? { outcome: { outcome: "selected", optionId: reject.optionId } } : { outcome: { outcome: "cancelled" } };
        },
      },
    );
    try {
      const session = await rpc.request<SessionResponse>("session/new", { cwd, mcpServers: [] }).catch((e: unknown) => {
        throw this.loginFailure(e, auth);
      });
      if (auth.auth?.mode !== "api_key") this.loginState?.note(true, this.spec.login?.planOf?.(session) ?? null);
      this.catalog?.noteConfig(session.configOptions);
      sessionId = session.sessionId ?? null;
      if (!sessionId) throw new Error(`${this.label} がセッションの ID を返しませんでした`);
      const result = await use(rpc, sessionId, session);
      const caps = init.agentCapabilities?.sessionCapabilities;
      if (caps?.delete) await rpc.request("session/delete", { sessionId }).catch(() => {});
      else if (caps?.close) await rpc.request("session/close", { sessionId }).catch(() => {});
      return result;
    } finally {
      rpc.close();
    }
  }
}
