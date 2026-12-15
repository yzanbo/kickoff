import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { compareVersions } from "@shared/ai/cliUpdates";
import { errorMessage } from "@shared/foundation/errors";
import { providerCan } from "@shared/ai/providers";
import { tellFailedNotice } from "@/features/ai/core/providers/shared/events";
import { createStopper, failureFlags, type Stopper } from "@/features/ai/core/providers/shared/turnLifecycle";
import type { StdioRpc } from "@/features/ai/core/providers/stdioRpc";
import type { SeatbeltPolicy } from "./sandbox";
import type { ApprovalContext } from "@/features/ai/core/permissionMode";
import type { ProviderCallbacks, ProviderTurnParams, ProviderTurnResult, TurnImage } from "@/features/ai/core/providers/types";
import { configChoiceFor, acpEnv, currentChoice, effortSent, modeFor, promptBlocks, sessionRequest } from "./config";
import { answerPermission, isRejection } from "./permissions";
import { promptLoop } from "./prompting";
import type { RequestPermissionRequest, SessionConfigOption, SessionNotification, SessionResponse, SetConfigOptionResponse, StopReason } from "./protocol";
import { createUpdateState, flushText, foreignUpdate, sessionUpdate } from "./updates";
import { emitOrQueueTodos, emitPlan, endSubagents } from "./delegation";
import { choicesOf, selectOf, type AcpCatalog } from "./catalog";
import type { AcpLoginWatch } from "./auth";
import { manualCompaction } from "./compact";
import { openAgent, type AgentLaunch } from "./agent";
import type { AcpAgentSpec } from "./spec";
import { createUnaskedWatch, unaskedToolMessage } from "./unasked";

export interface AcpTurnDeps {
  launch: AgentLaunch;
  spec: AcpAgentSpec;
  baseEnv: Record<string, string | undefined>;
  /** まるごと包んだ砂場の決まり（包んでいなければ null） */
  sandbox: SeatbeltPolicy | null;
  /** 会話を開いた・ログインが要ると断られたときに、サブスクのログインの様子を覚えに渡す（Kickoff がログインに関わらない CLI は省く） */
  login?: AcpLoginWatch | null;
  /** 届いたモデルの一覧とコマンドの覚え（acp/catalog.ts。モデル・コマンドを出さない CLI は省く） */
  catalog?: Pick<AcpCatalog, "noteConfig" | "noteConfigUpdate" | "noteCommands" | "commandNames" | "knownModelIds">;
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
  // 聞かずに動かす規則が CLI にあれば始めない（動いてしまったものは下の見張りが止める）
  const rules = deps.spec.savedRulesProblem?.();
  if (rules) return { status: "failed", sessionId: params.resumeSessionId, error: rules };
  const env = acpEnv(deps.baseEnv, params, deps.spec.keys);
  const watch = deps.spec.unaskedExemptDirs ? createUnaskedWatch({ cwd: params.cwd, exemptDirs: deps.spec.unaskedExemptDirs(env) }) : null;
  // 頼みなしに動いた理由（見つけたら作業を止め、失敗で返す）。halt はその止める合図（利用者が止めたのと同じ道で止める）
  let unasked: string | null = null;
  const halt = new AbortController();
  const turnSignal = AbortSignal.any([signal, halt.signal]);
  const tools = params.tools ?? [];
  const state = createUpdateState(
    tools.map((t) => t.name),
    { subagentOf: deps.spec.subagentOf, planFileOf: deps.spec.planFileOf, todosOf: deps.spec.todosOf, cwd: params.cwd },
  );
  const denials: string[] = [];
  let sessionId: string | null = params.resumeSessionId;
  let currentOptions: SessionConfigOption[] = [];
  let lastEffort: string | null = null;
  let initialized = false;
  let configUpdateSeq = 0;
  const tracksActualEffort = providerCan(deps.spec.id, "actual_effort");
  let loading = false;
  let rpc: StdioRpc | null = null;
  let closedReason: string | null = null;
  let cancelled!: () => void;
  const cancelledNow = new Promise<"cancelled">((resolve) => (cancelled = () => resolve("cancelled")));
  const approval: ApprovalContext = { cb, signal };
  // 「このセッションの間は許す」を Kickoff で覚える呼び出しの印（エージェントに覚えさせない CLI だけ）
  const remembered = deps.spec.allowOnceOnly ? new Set<string>() : null;

  const onNotification = (method: string, raw: unknown) => {
    if (method !== "session/update") {
      deps.spec.notification?.(method, raw, { sessionId, loading, emitTodos: (u, toolCallId) => emitOrQueueTodos(state, cb, u, toolCallId), cb });
      return;
    }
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
    // 設定の選択肢の更新（モデル切り替えに伴う thought_level の変化など）を覚える（init 確定前の途中更新からは effort を記録しない）
    if (p.update.sessionUpdate === "config_option_update") {
      const opts = (p.update as { configOptions?: unknown }).configOptions;
      if (Array.isArray(opts) && opts.length > 0) {
        currentOptions = opts as SessionConfigOption[];
        configUpdateSeq++;
        deps.catalog?.noteConfigUpdate(currentOptions);
        if (initialized && !loading && tracksActualEffort) {
          const nextEffort = currentChoice(currentOptions, "thought_level");
          if (nextEffort && nextEffort !== lastEffort) {
            lastEffort = nextEffort;
            cb.emit({ type: "effort", level: nextEffort });
          }
        }
      }
      return;
    }
    if (loading) return; // session/load は会話を流し直すので読み飛ばす
    sessionUpdate(p.update as Record<string, unknown> & { sessionUpdate: string }, cb, state);
    const what = unasked ? null : watch?.observe(p.update);
    if (what) {
      unasked = unaskedToolMessage(deps.spec.label, what);
      halt.abort();
    }
  };
  const onServerRequest = async (method: string, raw: unknown) => {
    if (method === "session/request_permission") {
      const request = raw as RequestPermissionRequest;
      watch?.requested(request.toolCall.toolCallId);
      const response = await answerPermission(
        { gate: params.gate, signal: turnSignal, tools, denied: (note) => denials.push(note), cwd: params.cwd, permissionMode: params.permissionMode, sandbox: deps.sandbox, remembered },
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
    const opened = await openAgent(deps, { env, cwd: params.cwd, params, onNotification, onServerRequest, onClosed: (reason) => (closedReason = reason) });
    rpc = opened.rpc;
    const caps = opened.init.agentCapabilities;
    const command = params.prompt.trim();
    const commandVersion = !params.compact && !params.images?.length ? deps.spec.localCommands?.get(command) : undefined;
    if (commandVersion && compareVersions(opened.init.agentInfo?.version ?? "0", commandVersion) < 0) {
      throw new Error(`${command} を使うには ${deps.spec.label} の CLI を ${commandVersion} 以降に更新してください`);
    }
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
    state.sessionId = id;
    state.subagentTracker =
      deps.spec.createSubagentTracker?.({
        sessionId: id,
        env,
        knownModels: () => {
          const opt = selectOf(currentOptions, "model");
          const current = opt ? choicesOf(opt).map((c) => c.value) : [];
          return current.length > 0 ? current : (deps.catalog?.knownModelIds() ?? []);
        },
        cb,
        onLinked: (subSessionId, toolCallId) => state.subagentSessions.set(subSessionId, toolCallId),
      }) ?? null;
    // 会話を開けたので、サブスクならログインしている（状態の覚えを、聞き直さずに直す）
    deps.login?.opened(session, params);
    if (session.configOptions && session.configOptions.length > 0) currentOptions = session.configOptions;
    const mode = session.modes ? modeFor(session.modes.availableModes, params.permissionMode) : null;
    // モードを変えられなければ始めない（守りがモードに頼るため）が、会話の ID を残すため、開始の知らせを出してから失敗にする
    const modeError: unknown = mode && mode !== session.modes?.currentModeId ? await rpc.request("session/set_mode", { sessionId: id, modeId: mode }).then(() => null, (e: unknown) => e ?? new Error("session/set_mode が失敗しました")) : null;
    // モデルを先に切り替え、その応答（または config_option_update）で更新された選択肢に対して考える深さを送る
    const modelChoice = configChoiceFor(currentOptions, "model", params.model);
    let modelStale = false;
    if (modelChoice) {
      const seqBefore = configUpdateSeq;
      const res = await rpc.request<SetConfigOptionResponse>("session/set_config_option", { sessionId: id, ...modelChoice }).catch(() => null);
      if (res?.configOptions && res.configOptions.length > 0) {
        currentOptions = res.configOptions;
        deps.catalog?.noteConfigUpdate(currentOptions, modelChoice.value);
      } else if (res !== null && configUpdateSeq === seqBefore) {
        // 切替成功にもかかわらず新しい選択肢も更新通知も来なかったため、旧モデルの選択肢を誤って出さない
        modelStale = true;
      }
    }
    const effortChoice = modelStale ? null : configChoiceFor(currentOptions, "thought_level", params.effort);
    // 深さを送れなければ、エージェントのいまの値のまま。応答または config_option_update に新しい選択肢が返れば CLI の適用値を優先する
    let effortSet = true;
    let effortUpdated = false;
    if (effortChoice) {
      const seqBefore = configUpdateSeq;
      const res = await rpc.request<SetConfigOptionResponse>("session/set_config_option", { sessionId: id, ...effortChoice }).catch(() => null);
      if (res === null) effortSet = false;
      else if (res.configOptions && res.configOptions.length > 0) {
        currentOptions = res.configOptions;
        effortUpdated = true;
      } else if (configUpdateSeq > seqBefore) {
        effortUpdated = true;
      }
    }
    const appliedModel = modelStale ? null : currentChoice(currentOptions, "model");
    const appliedEffort = modelStale
      ? null
      : effortChoice && effortSet && !effortUpdated
        ? effortSent(currentOptions, params.effort)
        : currentChoice(currentOptions, "thought_level");
    cb.emit({ type: "init", session_id: id, ...(appliedModel ? { model: appliedModel } : {}), permission_mode: params.permissionMode, effort: appliedEffort });
    initialized = true;
    if (tracksActualEffort && !params.compact && appliedEffort !== null && appliedEffort !== lastEffort) {
      lastEffort = appliedEffort;
      cb.emit({ type: "effort", level: appliedEffort });
    }
    if (modeError) throw modeError;

    stopper = createStopper(turnSignal, { interrupt: () => rpc?.notify("session/cancel", { sessionId: id }), onForced: cancelled });
    // 起動の途中（ここまで）で止められていたら、指示を送らずに中断で返す
    if (turnSignal.aborted) return unasked ? { status: "failed", sessionId: id, error: unasked } : { status: "cancelled", sessionId: id };
    state.manualCompact = params.compact;
    const compaction = params.compact ? manualCompaction(state, cb) : null;
    const prompts = promptLoop({ rpc, sessionId: id, steer: deps.spec.steer ?? false, signal: turnSignal, cancelledNow, onPromptEnd: () => {
        flushText(cb, state);
        state.rejected.clear();
      }, takeDenials: () => denials.splice(0) });
    loop = prompts;
    if (!commandVersion) cb.control?.({ tell: (text) => prompts.tell(text), stopTask: async () => {} });
    // システムプロンプトを受ける項目（標準の systemPrompt・CLI 独自の _meta）がなければ、新しい会話の最初の指示の頭に添える
    const takesSystemPrompt = Boolean(caps?.sessionCapabilities?.systemPrompt || deps.spec.systemPromptMeta);
    // 画像を指示と一緒に受け取れるエージェントには中身を渡す（受け取れなければ、指示に書き添えたパスを読む）
    const images = caps?.promptCapabilities?.image && !compaction ? await inlineImages(params.images ?? []) : [];
    const blocks = commandVersion ? [{ type: "text" as const, text: command }] : promptBlocks(params, { withSystemPrompt: fresh && !takesSystemPrompt, images });
    let stop: StopReason = await prompts.run(compaction?.blocks ?? blocks);
    if (turnSignal.aborted) stop = "cancelled";
    compaction?.finish(stop, deps.catalog?.commandNames(params.cwd) ?? []);
    state.subagentTracker?.stop();
    endSubagents(cb, state, stop);
    if (params.permissionMode === "plan") await emitPlan(cb, state.planFile, stop, `plan-${params.promptId ?? randomUUID()}`);
    // 止めたので送らなかった預かりの発言は、届かなかったことを知らせる
    const unsent = prompts.takeUnsent();
    if (unsent.length > 0) cb.emit(tellFailedNotice(unsent.length, "止めました"));
    if (stop === "max_tokens" || stop === "max_turn_requests") cb.emit({ type: "notice", message: `${deps.spec.label} が上限（${stop}）で止まりました` });
    if (unasked) return { status: "failed", sessionId: id, error: unasked };
    return stopResult(stop, id, state);
  } catch (e) {
    // サブスクでログインが要ると断られたら、ログインの案内に読み替える（API キーのときはエージェントの文のまま）
    const message = unasked ?? deps.login?.refused(e, params) ?? closedReason ?? errorMessage(e);
    const unsent = loop?.takeUnsent() ?? [];
    if (unsent.length > 0) cb.emit(tellFailedNotice(unsent.length));
    // 続ける会話がない（指示を送る前の失敗）なら、そう印を付ける（呼ぶ側が新しい会話で引き継ぎ直す）
    const missing = !signal.aborted && params.resumeSessionId !== null && deps.spec.sessionMissing?.(e) ? { resumeSessionMissing: true as const } : {};
    return { status: signal.aborted && !unasked ? "cancelled" : "failed", sessionId, error: message, ...missing, ...failureFlags(message) };
  } finally {
    state.subagentTracker?.stop();
    stopper?.dispose();
    cb.control?.(null);
    if (state.compacting) cb.compacting?.(false);
    rpc?.close();
  }
}
