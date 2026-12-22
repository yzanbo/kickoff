import fs from "node:fs";
import os from "node:os";
import { errorMessage } from "@shared/foundation/errors";
import type { ProviderUsage } from "@shared/ai/usage";
import type { ProviderCliStatus, ModelOption, ProviderAskDefault } from "@shared/ai/types";
import { findExecutable, runCommand } from "@/foundation/core/system/exec";
import type { AgentProvider, AskOptions, ProjectMcpRef, ProviderCallbacks, ProviderLogin, ProviderTurnParams, ProviderTurnResult } from "@/features/ai/core/providers/types";
import { askLightDefault, askModelOf, codexAskEffort, toModelOptions } from "./catalog";
import { appServerLaunch, forkConfig } from "./config";
import { startChatgptLogin } from "./login";
import type { AccountResponse, CodexModel, RateLimitsResponse, ThreadForkParams, ThreadItem, ThreadResponse, Turn } from "./protocol";
import { spawnStdio, type StdioSpawn } from "@/features/ai/core/providers/stdioRpc";
import { stoppedServerTables } from "./projectMcps";
import { listCodexModels, withSession } from "./session";
import { codexSessionRemoval } from "./removal";
import { confirmedMissingThread, runCodexTurn } from "./turn";
import { SessionMissingError } from "@/features/ai/core/providers/sessionMissing";
import { CliUpdateCheck } from "@/features/ai/core/providers/shared/cliUpdate";
import { noCodexUsage, normalizeCodexUsage } from "./usage";
import { USAGE_QUERY_TIMEOUT_MS, usageResult } from "@/features/ai/core/providers/shared/usage";
import { parseCliVersion } from "@shared/ai/cliUpdates";
import { withTimeout } from "@shared/foundation/time";
import { ASK_TIMEOUT_MS } from "@/features/ai/core/providers/shared/turnLifecycle";
import { PROVIDERS } from "@shared/ai/providers";

export interface CodexProviderOpts {
  /** app-server の起動（テストは偽物。省けば PATH の codex） */
  spawn?: StdioSpawn;
  /** app-server に渡す環境変数の元（省けば process.env） */
  env?: Record<string, string | undefined>;
  /** 入れた codex の新しい版の確かめ（テストは差し替える。省けば Homebrew・npm に 1 日 1 回聞く） */
  updates?: CliUpdateCheck;
}

/**
 * Codex（OpenAI の Codex CLI）を `codex app-server` の JSON-RPC で動かすプロバイダー。
 * 会話 = スレッド（Kickoff のセッション ID = スレッドの ID）、1 回の実行 = ターン。分岐は thread/fork（ターンの ID まで）、モデルは model/list、
 * 使用枠は account/rateLimits/read、1 回だけ聞くのは一時のスレッド（ephemeral）
 */
/** モデル一覧のキャッシュ有効期間（1 時間、modelCatalog.ts とそろえる） */
const MODEL_CATALOG_TTL_MS = 60 * 60_000;

export class CodexProvider implements AgentProvider {
  readonly id = "codex" as const;
  readonly label = "Codex";
  readonly implemented = true;
  private readonly executable: string | null;
  private readonly spawn: StdioSpawn | null;
  private readonly baseEnv: Record<string, string | undefined>;
  private readonly updates: CliUpdateCheck;
  private cachedCatalog: { at: number; models: CodexModel[] } | null = null;

  constructor(private readonly opts: CodexProviderOpts = {}) {
    this.updates = opts.updates ?? new CliUpdateCheck("codex");
    this.executable = opts.spawn ? "codex" : findExecutable(["codex"]);
    this.spawn = opts.spawn ?? (this.executable ? spawnStdio(this.executable) : null);
    this.baseEnv = opts.env ?? process.env;
  }

  readonly sessionRemoval = codexSessionRemoval({
    installed: () => this.spawn !== null && (this.opts.spawn !== undefined || fs.existsSync(this.executable!)),
    session: (fn, timeoutMs) => this.session(fn, os.homedir(), timeoutMs),
  });

  /** 用事を 1 つ済ませる短い app-server（サブスクのログインのまま） */
  private session<T>(fn: Parameters<typeof withSession<T>>[1], cwd = os.homedir(), timeoutMs?: number): Promise<T> {
    if (!this.spawn) return Promise.reject(new Error("codex CLI が見つかりません"));
    const { args, env } = appServerLaunch(this.baseEnv, {});
    return withSession({ spawn: this.spawn, args, env, cwd, timeoutMs }, fn);
  }

  async status(): Promise<ProviderCliStatus> {
    const base = { id: this.id, label: this.label, implemented: true };
    if (!this.executable) return { ...base, installed: false, logged_in: false, detail: PROVIDERS.codex.installHint };
    const executable = this.executable;
    const version = this.opts.spawn ? null : await runCommand(executable, ["--version"], { timeout: 5000 }).then(parseCliVersion, () => null);
    // 新しい版は、ログインの様子と並べて聞く（聞けなくても状態は出す）
    const update = this.updates.of(executable, version).catch(() => null);
    const extra = async () => ({ version, update: await update });
    try {
      const res = await this.session((rpc) => rpc.request<AccountResponse>("account/read", {}));
      const account = res.account;
      const email = account?.type === "chatgpt" ? (account.email ?? undefined) : undefined;
      const plan = account?.type === "chatgpt" ? account.planType : undefined;
      return {
        ...base,
        ...(await extra()),
        installed: true,
        logged_in: account !== null,
        account: email,
        plan,
        detail: account
          ? `${account.type === "apiKey" ? "API キーでログイン済み" : "ChatGPT でログイン済み"}${plan ? `（${plan} プラン）` : ""}`
          : "未ログインです。Kickoff の設定から ChatGPT でログインするか、ターミナルで `codex login` を流してください",
      };
    } catch (e) {
      return { ...base, ...(await extra()), installed: true, logged_in: false, detail: `ログイン状態を取得できませんでした: ${errorMessage(e)}` };
    }
  }

  /** 認証と期限切れの処理は app-server に任せ、Kickoff はアカウントと枠だけを聞く（入っていなければ起動せずに見られない理由を返す） */
  usage(): Promise<ProviderUsage> {
    if (!this.spawn) return Promise.resolve(usageResult("codex").unavailable(PROVIDERS.codex.installHint));
    return this.session(async (rpc) => {
      const { account } = await rpc.request<AccountResponse>("account/read", {});
      if (account?.type !== "chatgpt") return noCodexUsage(account);
      const { rateLimits } = await rpc.request<RateLimitsResponse>("account/rateLimits/read", undefined);
      return normalizeCodexUsage(rateLimits, account);
    }, os.homedir(), USAGE_QUERY_TIMEOUT_MS);
  }

  /** 見せるモデルの一覧（ask のモデル選びにも使う） */
  private catalog(): Promise<CodexModel[]> {
    return this.session((rpc) => listCodexModels(rpc, false));
  }

  /** モデル一覧を 1 時間覚えて使う（空・失敗時は記憶せず取り直す） */
  private async catalogCached(): Promise<CodexModel[]> {
    if (this.cachedCatalog && Date.now() - this.cachedCatalog.at < MODEL_CATALOG_TTL_MS) return this.cachedCatalog.models;
    const models = await this.catalog();
    if (models.length > 0) this.cachedCatalog = { at: Date.now(), models };
    return models;
  }

  async models(): Promise<ModelOption[]> {
    return toModelOptions(await this.catalogCached().catch(() => []));
  }

  async askDefault(): Promise<ProviderAskDefault> {
    return askLightDefault(await this.catalogCached().catch(() => []));
  }

  /**
   * ツールを使わずに 1 回だけ聞く: 一時フォルダで（作業場所の AGENTS.md などを読ませない）、一時のスレッド（ephemeral。記録を残さない）・読むだけの砂場・聞かない（never）で動かし、
   * 最後の返答の文を返す。モデルは modelId 指定または一覧の区分（catalog.ts）で決める
   */
  async ask(prompt: string, options?: AskOptions): Promise<string> {
    const models = await this.catalogCached().catch(() => []);
    const visible = models.filter((m) => !m.hidden);
    const { model, effort } = (() => {
      if (options?.modelId !== undefined) {
        const chosenId = options.modelId;
        const found = chosenId ? (visible.find((m) => m.model === chosenId) ?? models.find((m) => m.model === chosenId)) : undefined;
        return {
          model: chosenId,
          effort: options.effort !== undefined ? codexAskEffort(found, options.effort) : null,
        };
      }
      const tier = options?.model ?? "light";
      if (tier === "light") {
        const def = askLightDefault(models);
        const found = def.model ? visible.find((m) => m.model === def.model) : undefined;
        return {
          model: def.model,
          effort: options?.effort !== undefined ? codexAskEffort(found, options.effort) : def.effort,
        };
      }
      const std = askModelOf(models, "standard");
      const found = std.model ? visible.find((m) => m.model === std.model) : undefined;
      return {
        model: std.model,
        effort: options?.effort !== undefined ? codexAskEffort(found, options.effort) : std.effort,
      };
    })();
    const cwd = os.tmpdir();
    if (!this.spawn) throw new Error("codex CLI が見つかりません");
    const { args, env } = appServerLaunch(this.baseEnv, {});
    let text = "";
    let finish!: (turn: Turn) => void;
    const done = new Promise<Turn>((resolve) => (finish = resolve));
    return withSession(
      {
        spawn: this.spawn,
        args,
        env,
        cwd,
        onNotification: (method, raw) => {
          const p = raw as { item?: ThreadItem; turn?: Turn };
          if (method === "item/completed" && p.item?.type === "agentMessage") text = (p.item as Extract<ThreadItem, { type: "agentMessage" }>).text;
          if (method === "turn/completed" && p.turn) finish(p.turn);
        },
        onClosed: (reason) => finish({ id: "", status: "failed", error: { message: reason, codexErrorInfo: null, additionalDetails: null } }),
      },
      async (rpc) => {
        const thread = await rpc.request<ThreadResponse>("thread/start", { model, cwd, ephemeral: true, approvalPolicy: "never", sandbox: "read-only" });
        await rpc.request("turn/start", { threadId: thread.thread.id, input: [{ type: "text", text: prompt, text_elements: [] }], effort });
        const turn = await withTimeout(done, ASK_TIMEOUT_MS, "Codex が時間内に答えませんでした");
        if (turn.status !== "completed") throw new Error(turn.error?.message ?? "Codex が答えませんでした");
        return text.trim();
      },
    );
  }

  /**
   * 会話をターン（messageId = ターンの ID）までで分けた、新しいスレッドを作る（keep は Codex では使わない。スレッドは Codex が自分で持つ）。
   * 新しいスレッドは作業場所の設定を読んで MCP サーバーを起動するので、作業と同じく止める MCP（stoppedMcps）を止める
   */
  async fork(sessionId: string, messageId: string, cwd: string, opts: { stoppedMcps?: readonly ProjectMcpRef[] } = {}): Promise<string> {
    const params = { threadId: sessionId, lastTurnId: messageId, cwd, excludeTurns: true, config: forkConfig(cwd, stoppedServerTables(cwd, opts.stoppedMcps)) } satisfies ThreadForkParams;
    const res = await this.session((rpc) => rpc.request<ThreadResponse>("thread/fork", params), cwd).catch((e: unknown) => {
      throw confirmedMissingThread(e, sessionId, "thread/fork") ? new SessionMissingError(this.label) : e;
    });
    return res.thread.id;
  }

  /** ブラウザでのログインを始める（login.ts。Codex がログインを受けて ~/.codex に書く。設定の「接続」から） */
  login(): Promise<ProviderLogin> {
    if (!this.spawn) return Promise.reject(new Error("codex CLI が見つかりません"));
    const { args, env } = appServerLaunch(this.baseEnv, {});
    return startChatgptLogin({ spawn: this.spawn, args, env, cwd: os.homedir() });
  }

  run(params: ProviderTurnParams, callbacks: ProviderCallbacks, signal: AbortSignal): Promise<ProviderTurnResult> {
    if (!this.spawn) return Promise.resolve({ status: "failed", sessionId: params.resumeSessionId, error: PROVIDERS.codex.installHint });
    return runCodexTurn({ spawn: this.spawn, baseEnv: this.baseEnv }, params, callbacks, signal);
  }
}
