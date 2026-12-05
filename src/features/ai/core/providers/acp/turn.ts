import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { errorMessage } from "@shared/foundation/errors";
import { tellFailedNotice } from "@/features/ai/core/providers/shared/events";
import { createStopper, failureFlags, type Stopper } from "@/features/ai/core/providers/shared/turnLifecycle";
import { StdioRpc, StdioRpcError, type StdioSpawn } from "@/features/ai/core/providers/stdioRpc";
import type { SeatbeltPolicy } from "./sandbox";
import { CLIENT_INFO } from "@/features/ai/core/providers/shared/process";
import type { ApprovalContext } from "@/features/ai/core/permissionMode";
import type { ProviderCallbacks, ProviderTurnParams, ProviderTurnResult, TurnImage } from "@/features/ai/core/providers/types";
import type { ProviderId } from "@shared/settings/types";
import { configChoices, acpEnv, modeFor, promptBlocks, sessionRequest } from "./config";
import { answerPermission, isRejection } from "./permissions";
import { promptLoop } from "./prompting";
import { ACP_AUTH_REQUIRED, ACP_PROTOCOL_VERSION, type InitializeResponse, type RequestPermissionRequest, type SessionNotification, type SessionResponse, type StopReason, type ToolCall } from "./protocol";
import { createUpdateState, flushText, foreignUpdate, sessionUpdate } from "./updates";
import { emitPlan, endSubagents, type AcpPlanFile, type AcpSubagentCall } from "./delegation";
import type { AcpCatalog } from "./catalog";
import { manualCompaction } from "./compact";

/** Kickoff から始めるログイン（サブスク。acp/auth.ts） */
export interface AcpLogin {
  /** ブラウザでのログインに使う authenticate の方法（エージェント自身がブラウザを開き、ログインが終わると答える） */
  methodId: string;
  /** ログインとログインの確かめの起動の引数 */
  args: string[];
  /** ログインしていないときの案内（状態の文と、実行がログインが要ると断られたときの文） */
  notLoggedIn: string;
  /** session/new の答えから、プランの名前（読めなければ null） */
  planOf?(session: SessionResponse): string | null;
}

/** CLI ごとの違い（cursor/・gemini/ が決める） */
export interface AcpAgentSpec {
  /** AI の ID（詰まりの見張りの名前にも使う） */
  id: ProviderId;
  label: string;
  /** 起動の引数（"acp" など） */
  args(params: Pick<ProviderTurnParams, "auth">): string[];
  /** 鍵の環境変数（サブスクでは外す）と、API キーを入れる変数（なければ null） */
  keys: { keyVars: string[]; apiKeyVar: string | null };
  /** authenticate で使う方法の ID（エージェントが出した一覧にあるときだけ呼ぶ。null なら呼ばない） */
  authMethod(params: Pick<ProviderTurnParams, "auth">): string | null;
  /** 動かせない理由（API キーが要るのにないなど。なければ null） */
  authProblem?(params: Pick<ProviderTurnParams, "auth">): string | null;
  /**
   * API キーのときに authenticate を必ず通す（エージェントが API キーの方法を出さなければ止める）。
   * 通さないと、エージェントが保存したアカウントのログインに黙って切り替わり、利用者が選んだのと違う支払い・枠で動くため
   */
  apiKeyAuthRequired?: boolean;
  /**
   * Kickoff から始めるログイン（サブスク）。あれば、状態はログインしているかをエージェントに聞いて見分け、実行がログインが要ると断られたら案内に読み替える。
   * 省けば Kickoff はログインに関わらない（いつもログイン済みとして扱う）
   */
  login?: AcpLogin;
  /** CLI 独自の頼み（Cursor の cursor/ask_question など）。答えなければ undefined */
  extension?(method: string, params: unknown, ctx: ApprovalContext): Promise<unknown> | undefined;
  /**
   * 「このセッションの間は許す」をエージェントに覚えさせず、Kickoff がこの実行の間覚える（エージェントには allow_once だけを返す。
   * エージェントが覚えると、以後の頼みが来なくなり Kickoff の守りが当たらないため）
   */
  allowOnceOnly?: boolean;
  /**
   * 作業中に伝えた発言を、預からずにすぐ次の指示（session/prompt）として送る（エージェントがいまの作業を end_turn で区切り、同じ会話で両方に答える）。
   * 省けば預かって、いまの指示が終わってから送る
   */
  steer?: boolean;
  /** システムプロンプトに足す文を、標準の systemPrompt の代わりに渡す CLI 独自の _meta（新しい会話と続きの両方で渡す） */
  systemPromptMeta?(text: string): Record<string, unknown>;
  /** 続ける会話がもうないと答えた失敗か（session/resume・session/load の失敗。AI を替えて続ける・作業場所を移すの戻り道が新しい会話に替える） */
  sessionMissing?(error: unknown): boolean;
  /** サブエージェントを起動するツールの呼び出しか（あれば Agent の形の 1 行にし、ほかの会話から届いたツールをその下に出す。違えば null） */
  subagentOf?(call: ToolCall): AcpSubagentCall | null;
  /** 計画モードで書いた計画の文書か（あれば、計画モードの作業の終わりに ExitPlanMode の形で出す。違えば null。cwd は作業フォルダ） */
  planFileOf?(call: ToolCall, cwd: string): AcpPlanFile | null;
}

/** エージェントの起動（起動する関数と引数。砂場で包むときは sandbox-exec とその引数） */
export interface AgentLaunch {
  spawn: StdioSpawn;
  args: string[];
}

export interface AcpTurnDeps {
  launch: AgentLaunch;
  spec: AcpAgentSpec;
  baseEnv: Record<string, string | undefined>;
  /** まるごと包んだ砂場の決まり（包んでいなければ null） */
  sandbox: SeatbeltPolicy | null;
  /** サブスクで動かしてログインの様子が分かったら知らせる（状態の覚え acp/loginState.ts。plan は答えたプランの名前・分からなければ null） */
  loginSeen?(loggedIn: boolean, plan?: string | null): void;
  /** 届いたモデルの一覧とコマンドの覚え（acp/catalog.ts。モデル・コマンドを出さない CLI は省く） */
  catalog?: Pick<AcpCatalog, "noteConfig" | "noteCommands" | "commandNames">;
}

/** ログインが要ると断られた失敗か（ACP の auth_required） */
export const authRequired = (error: unknown): boolean => error instanceof StdioRpcError && error.code === ACP_AUTH_REQUIRED;

/** Kickoff はファイルの読み書き・端末をエージェントに貸さない（エージェントが自分のツールで行い、権限の頼みで守りを当てる） */
const CLIENT_CAPABILITIES = { fs: { readTextFile: false, writeTextFile: false }, terminal: false };

/** エージェントを起動して initialize（と、要れば authenticate）まで済ませる */
export async function openAgent(
  deps: Pick<AcpTurnDeps, "launch" | "spec">,
  opts: { env: Record<string, string | undefined>; cwd: string; params: Pick<ProviderTurnParams, "auth" | "onAgentSpawned">; onNotification?: (method: string, params: unknown) => void; onServerRequest?: (method: string, params: unknown) => Promise<unknown>; onClosed?: (reason: string) => void },
): Promise<{ rpc: StdioRpc; init: InitializeResponse }> {
  const proc = deps.launch.spawn(deps.launch.args, { env: opts.env, cwd: opts.cwd });
  // 診断が今回の AI のプロセスを見分けるよう pid を知らせる（メインへの知らせは spawnStdio が済ませる）
  if (proc.pid !== undefined) opts.params.onAgentSpawned?.(proc.pid);
  const refuse = async (method: string) => {
    throw new Error(`Kickoff は ${method} に答えません`);
  };
  // 起動の途中の失敗で止めるのはこちら（止めた知らせを流すと、呼ぶ側が「止めました」を理由にして、投げた失敗の理由を隠す）
  let failedToOpen = false;
  const onClosed = (reason: string) => {
    if (!failedToOpen) opts.onClosed?.(reason);
  };
  const rpc = new StdioRpc(proc, opts.onNotification ?? (() => {}), opts.onServerRequest ?? refuse, onClosed, { label: deps.spec.label, provider: deps.spec.id, jsonrpc: true });
  try {
    const init = await rpc.request<InitializeResponse>("initialize", { protocolVersion: ACP_PROTOCOL_VERSION, clientCapabilities: CLIENT_CAPABILITIES, clientInfo: CLIENT_INFO });
    const method = deps.spec.authMethod(opts.params);
    if (method && (init.authMethods ?? []).some((m) => m.id === method)) await rpc.request("authenticate", { methodId: method });
    else if (opts.params.auth?.mode === "api_key" && deps.spec.apiKeyAuthRequired) throw new Error(`${deps.spec.label} が API キーでの認証${method ? `（${method}）` : ""}を受け付けないので、保存したログインに切り替わらないよう止めました`);
    return { rpc, init };
  } catch (e) {
    failedToOpen = true;
    rpc.close();
    throw e;
  }
}

/** 指示の終わりの理由を Kickoff の結果にする */
function stopResult(stop: StopReason, sessionId: string, state: { lastText: string; usage: { used: number; size: number } | null; costUsd: number | undefined }): ProviderTurnResult {
  const context = state.usage ? { context: { tokens: state.usage.used, window: state.usage.size } } : {};
  const cost = state.costUsd !== undefined ? { costUsd: state.costUsd } : {};
  if (stop === "cancelled") return { status: "cancelled", sessionId, ...context, ...cost };
  if (stop === "refusal") return { status: "failed", sessionId, error: "AI が続けるのを断りました", ...context, ...cost };
  return { status: "completed", sessionId, result: state.lastText, ...context, ...cost };
}

/** 指示と一緒に渡す画像の大きさの上限（1 枚。base64 にして JSON-RPC の 1 行に載せるため。超えたものは指示に書き添えたパスで読ませる） */
const MAX_INLINE_IMAGE_BYTES = 5 * 1024 * 1024;

/** 添えた画像の中身（base64。読めない・上限を超えるものは除く） */
async function inlineImages(images: TurnImage[]): Promise<{ data: string; mimeType: string }[]> {
  const inlined: { data: string; mimeType: string }[] = [];
  for (const image of images) {
    const size = await fs.stat(image.path).then((s) => s.size, () => null);
    if (size === null || size > MAX_INLINE_IMAGE_BYTES) continue;
    const data = await fs.readFile(image.path).catch(() => null);
    if (data) inlined.push({ data: data.toString("base64"), mimeType: image.mimeType });
  }
  return inlined;
}

/**
 * 1 回の実行（initialize → session/new か続き（session/resume、なければ session/load）→ session/prompt → 終わりの理由）。
 * 作業中に伝えた発言・断った理由の送り方は prompting.ts（steer の CLI は発言をすぐ送り、ほかは預かって指示の終わりに送る）
 */
export async function runAcpTurn(deps: AcpTurnDeps, params: ProviderTurnParams, cb: ProviderCallbacks, signal: AbortSignal): Promise<ProviderTurnResult> {
  if (signal.aborted) return { status: "cancelled", sessionId: params.resumeSessionId };
  const problem = deps.spec.authProblem?.(params);
  if (problem) return { status: "failed", sessionId: params.resumeSessionId, error: problem };
  const tools = params.tools ?? [];
  const state = createUpdateState(
    tools.map((t) => t.name),
    { subagentOf: deps.spec.subagentOf, planFileOf: deps.spec.planFileOf, cwd: params.cwd },
  );
  const denials: string[] = [];
  let sessionId: string | null = params.resumeSessionId;
  let loading = false;
  let rpc: StdioRpc | null = null;
  let closedReason: string | null = null;
  let cancelled!: () => void;
  const cancelledNow = new Promise<"cancelled">((resolve) => (cancelled = () => resolve("cancelled")));
  const approval: ApprovalContext = { cb, signal };
  // 「このセッションの間は許す」を Kickoff で覚える呼び出しの印（エージェントに覚えさせない CLI だけ）
  const remembered = deps.spec.allowOnceOnly ? new Set<string>() : null;

  const onNotification = (method: string, raw: unknown) => {
    if (method !== "session/update") return;
    const p = raw as SessionNotification;
    // ほかの会話（CLI がサブエージェントに開いた会話）のツールは、起動したサブエージェントの下に出す
    if (sessionId && p.sessionId !== sessionId) {
      if (!loading) foreignUpdate(p.update as Record<string, unknown> & { sessionUpdate: string }, cb, state, p.sessionId);
      return;
    }
    // / のコマンドは覚えて候補に出す（会話の流し直しの間に届いたものも）
    if (p.update.sessionUpdate === "available_commands_update") {
      const commands = (p.update as { availableCommands?: unknown }).availableCommands;
      if (Array.isArray(commands)) deps.catalog?.noteCommands(params.cwd, commands);
      return;
    }
    if (loading) return; // session/load は会話を流し直すので読み飛ばす
    sessionUpdate(p.update as Record<string, unknown> & { sessionUpdate: string }, cb, state);
  };
  const onServerRequest = async (method: string, raw: unknown) => {
    if (method === "session/request_permission") {
      const request = raw as RequestPermissionRequest;
      const response = await answerPermission(
        { gate: params.gate, signal, tools, denied: (note) => denials.push(note), cwd: params.cwd, permissionMode: params.permissionMode, sandbox: deps.sandbox, remembered },
        request,
      );
      if (isRejection(request, response)) state.rejected.add(request.toolCall.toolCallId);
      return response;
    }
    const handled = deps.spec.extension?.(method, raw, approval);
    if (handled) return handled;
    throw new Error(`Kickoff は ${method} に対応していません`);
  };
  // 止めたら session/cancel。指示の終わりが返らなければ、待ったあとに中断で返す（エージェントごと止める）
  let stopper: Stopper | null = null;
  let loop: ReturnType<typeof promptLoop> | null = null;

  try {
    const opened = await openAgent(deps, { env: acpEnv(deps.baseEnv, params, deps.spec.keys), cwd: params.cwd, params, onNotification, onServerRequest, onClosed: (reason) => (closedReason = reason) });
    rpc = opened.rpc;
    const caps = opened.init.agentCapabilities;
    const base = sessionRequest(params, caps, deps.spec.systemPromptMeta);
    let fresh = !sessionId;
    let session: SessionResponse;
    if (sessionId && caps?.sessionCapabilities?.resume) {
      session = await rpc.request<SessionResponse>("session/resume", { ...base, sessionId });
    } else if (sessionId && caps?.loadSession) {
      loading = true;
      session = await rpc.request<SessionResponse>("session/load", { ...base, sessionId }).finally(() => (loading = false));
    } else {
      if (sessionId) cb.emit({ type: "notice", message: `${deps.spec.label} は会話の続きに対応していないので、新しい会話で始めました` });
      session = await rpc.request<SessionResponse>("session/new", base);
      sessionId = session.sessionId ?? null;
      fresh = true;
      // 開いたばかりの会話の設定の選択肢（Kickoff が選ぶ前の既定）をモデルの一覧に使う
      deps.catalog?.noteConfig(session.configOptions);
    }
    if (!sessionId) throw new Error(`${deps.spec.label} がセッションの ID を返しませんでした`);
    const id: string = sessionId;
    // 会話を開けたので、サブスクならログインしている（状態の覚えを、聞き直さずに直す）
    if (params.auth?.mode !== "api_key") deps.loginSeen?.(true, deps.spec.login?.planOf?.(session) ?? null);
    cb.emit({ type: "init", session_id: id, ...(params.model ? { model: params.model } : {}), permission_mode: params.permissionMode, effort: params.effort });
    const mode = session.modes ? modeFor(session.modes.availableModes, params.permissionMode) : null;
    if (mode && mode !== session.modes?.currentModeId) await rpc.request("session/set_mode", { sessionId: id, modeId: mode });
    for (const choice of configChoices(session.configOptions ?? [], params)) await rpc.request("session/set_config_option", { sessionId: id, ...choice }).catch(() => {});

    stopper = createStopper(signal, { interrupt: () => rpc?.notify("session/cancel", { sessionId: id }), onForced: cancelled });
    // 起動の途中（ここまで）で止められていたら、指示を送らずに中断で返す
    if (signal.aborted) return { status: "cancelled", sessionId: id };
    state.manualCompact = params.compact;
    const compaction = params.compact ? manualCompaction(state, cb) : null;
    const prompts = promptLoop({ rpc, sessionId: id, steer: deps.spec.steer ?? false, signal, cancelledNow, onPromptEnd: () => {
        flushText(cb, state);
        state.rejected.clear();
      }, takeDenials: () => denials.splice(0) });
    loop = prompts;
    cb.control?.({ tell: (text) => prompts.tell(text), stopTask: async () => {} });
    // システムプロンプトを受ける項目（標準の systemPrompt・CLI 独自の _meta）がなければ、新しい会話の最初の指示の頭に添える
    const takesSystemPrompt = Boolean(caps?.sessionCapabilities?.systemPrompt || deps.spec.systemPromptMeta);
    // 画像を指示と一緒に受け取れるエージェントには中身を渡す（受け取れなければ、指示に書き添えたパスを読む）
    const images = caps?.promptCapabilities?.image && !compaction ? await inlineImages(params.images ?? []) : [];
    let stop: StopReason = await prompts.run(compaction?.blocks ?? promptBlocks(params, { withSystemPrompt: fresh && !takesSystemPrompt, images }));
    if (signal.aborted) stop = "cancelled";
    compaction?.finish(stop, deps.catalog?.commandNames(params.cwd) ?? []);
    endSubagents(cb, state, stop);
    if (params.permissionMode === "plan") await emitPlan(cb, state.planFile, stop, `plan-${params.promptId ?? randomUUID()}`);
    // 止めたので送らなかった預かりの発言は、届かなかったことを知らせる
    const unsent = prompts.takeUnsent();
    if (unsent.length > 0) cb.emit(tellFailedNotice(unsent.length, "止めました"));
    if (stop === "max_tokens" || stop === "max_turn_requests") cb.emit({ type: "notice", message: `${deps.spec.label} が上限（${stop}）で止まりました` });
    return stopResult(stop, id, state);
  } catch (e) {
    // サブスクでログインが要ると断られたら、ログインの案内に読み替える（API キーのときはエージェントの文のまま）
    const notLoggedIn = params.auth?.mode !== "api_key" && authRequired(e) ? (deps.spec.login?.notLoggedIn ?? null) : null;
    if (notLoggedIn) deps.loginSeen?.(false);
    const message = notLoggedIn ?? closedReason ?? errorMessage(e);
    const unsent = loop?.takeUnsent() ?? [];
    if (unsent.length > 0) cb.emit(tellFailedNotice(unsent.length));
    // 続ける会話がない（指示を送る前の失敗）なら、そう印を付ける（呼ぶ側が新しい会話で引き継ぎ直す）
    const missing = !signal.aborted && params.resumeSessionId !== null && deps.spec.sessionMissing?.(e) ? { resumeSessionMissing: true as const } : {};
    return { status: signal.aborted ? "cancelled" : "failed", sessionId, error: message, ...missing, ...failureFlags(message) };
  } finally {
    stopper?.dispose();
    cb.control?.(null);
    if (state.compacting) cb.compacting?.(false);
    rpc?.close();
  }
}
