// Claude Code（Agent SDK）の実機疎通プローブ（SDK は必ず claude/wire.ts 経由で読む）
import type { PermissionMode } from "@shared/settings/types";
import { permissionOnlyGate } from "@/features/ai/core/permissionMode";
import { createCanUseTool } from "@/features/ai/core/providers/claude/approvals";
import { agentEnv } from "@/features/ai/core/providers/claude/env";
import { createInputChannel } from "@/features/ai/core/providers/claude/input";
import { mcpServersOf, toolAllowList } from "@/features/ai/core/providers/claude/mcpServers";
import { createMessageState, emitSdkMessage } from "@/features/ai/core/providers/claude/messages";
import { turnHooks } from "@/features/ai/core/providers/claude/policy";
import {
  MCP_SERVERS_DELIVERY,
  SETTINGS_DELIVERY,
  TESTED_VERSION,
  bundledClaudeVersion,
  query,
  resolveClaudeExecutable,
  type CanUseTool,
  type HookCallbackMatcher,
  type HookEvent,
  type SDKMessage,
  type SDKResultMessage,
} from "@/features/ai/core/providers/claude/wire";
import { isUsageLimitError } from "@/features/ai/core/providers/shared/usageLimit";
import {
  verifyClaudeCoreApproval,
  verifyClaudeCoreAuto,
  verifyClaudeExternalDefault,
  verifyClaudeExternalPlan,
  type ClaudeTurnObservation,
} from "./claudeVerify";
import { classifyEnvError, combineStatuses, envReasonOf } from "./report";
import type { ProbeServer } from "./server";
import { ProbeEnvError, type ProbeCaseResult, type ProbeRunOptions, type ProviderProbeResult } from "./types";
import { PROBE_PROMPTS, createProbeCallbacks, minimalTurnParams } from "./verify";

/** テストから差し替える依存 */
export interface ClaudeProbeDeps {
  query?: typeof query;
  executable?: string;
  cliVersion?: string | null;
  env?: Record<string, string | undefined>;
}

/**
 * 計画モードの計画のファイルの置き場（作業フォルダ = 一時フォルダからの相対）。
 * 既定の ~/.claude/plans は settingSources: [] でも使われ、利用者のホームに書いてしまうため、後片付けで消える一時フォルダの中へ向ける
 */
export const PROBE_PLANS_DIRECTORY = ".claude-plans";

const providerRes = (cliVer: string | null, model: string | null, cases: ProbeCaseResult[], started: number, envReason?: string): ProviderProbeResult => {
  const status = cases.length === 0 ? "env" : combineStatuses(cases.map((c) => c.status));
  return { provider: "claude", testedVersion: TESTED_VERSION, cliVersion: cliVer, model, status, ...(envReason ? { envReason } : {}), cases, durationMs: Date.now() - started };
};

function summarizeSdkMessage(msg: SDKMessage): Record<string, unknown> {
  if (msg.type === "system") return { type: msg.type, subtype: msg.subtype, ...("model" in msg ? { model: msg.model, permissionMode: msg.permissionMode } : {}) };
  if (msg.type === "assistant") return { type: msg.type, content: msg.message.content };
  if (msg.type === "user") return { type: msg.type, content: msg.message.content };
  if (msg.type === "result") return { type: msg.type, subtype: msg.subtype, is_error: msg.is_error, permission_denials: msg.permission_denials };
  if (msg.type === "rate_limit_event") return { type: msg.type, status: msg.rate_limit_info.status };
  return { type: msg.type };
}

/** 1 ケース分の Claude Agent SDK query を実行し、生データと Kickoff 変換結果を収集する */
async function runClaudeCase(
  queryFn: typeof query,
  executable: string,
  env: Record<string, string | undefined>,
  server: ProbeServer,
  opts: ProbeRunOptions,
  spec: { prompt: string; permissionMode: PermissionMode },
): Promise<ClaudeTurnObservation & { rateLimited: boolean; limitMessage: string | null }> {
  const abortController = new AbortController();
  let timedOut = false;
  const onAbort = () => abortController.abort();
  opts.signal.addEventListener("abort", onAbort, { once: true });
  if (opts.signal.aborted) onAbort();
  const timer = setTimeout(() => {
    timedOut = true;
    abortController.abort();
  }, opts.timeoutMs);

  const preToolUseCalls: { toolName: string; toolInput: unknown }[] = [];
  const canUseToolCalls: { toolName: string; input: unknown; behavior: string }[] = [];
  const rawMessages: unknown[] = [];

  const { callbacks, events, approvals } = createProbeCallbacks(async () => ({ action: "deny", message: "probe reject" }));
  const gate = permissionOnlyGate({ cb: callbacks, signal: opts.signal, permissionMode: spec.permissionMode });
  const turnParams = minimalTurnParams({
    cwd: opts.cwd,
    prompt: spec.prompt,
    permissionMode: spec.permissionMode,
    gate,
    tools: [server.coreEndpoint],
    model: opts.model,
  });

  const baseHooks = turnHooks(turnParams, callbacks);
  const preHookMatchers: HookCallbackMatcher[] = (baseHooks.PreToolUse ?? []).map((matcher) => ({
    ...matcher,
    hooks: matcher.hooks.map((fn) => async (input, toolUseId, hookOpts) => {
      if (input.hook_event_name === "PreToolUse") preToolUseCalls.push({ toolName: input.tool_name, toolInput: input.tool_input });
      return fn(input, toolUseId, hookOpts);
    }),
  }));
  const hooks: Partial<Record<HookEvent, HookCallbackMatcher[]>> = { ...baseHooks, PreToolUse: preHookMatchers };

  const baseCanUseTool = createCanUseTool(callbacks);
  const wrappedCanUseTool: CanUseTool = async (toolName, input, toolOpts) => {
    const decision = await baseCanUseTool(toolName, input, toolOpts);
    canUseToolCalls.push({ toolName, input, behavior: decision?.behavior ?? "unknown" });
    return decision;
  };

  const input = createInputChannel(spec.prompt);
  const mcpServers = mcpServersOf([server.coreEndpoint, server.externalEndpoint]);
  // allowedTools にはコア役の autoAllow だけを渡す
  const allowedTools = toolAllowList([server.coreEndpoint]);
  const messageState = createMessageState();

  let sessionId: string | null = null;
  let observedModel: string | null = null;
  let observedMode: string | null = null;
  let finalResult: SDKResultMessage | null = null;
  let rateLimited = false;
  let limitMessage: string | null = null;

  let q: ReturnType<typeof queryFn> | null = null;
  try {
    q = queryFn({
      prompt: input.messages,
      options: {
        cwd: opts.cwd,
        model: opts.model || undefined,
        systemPrompt: { type: "preset", preset: "claude_code", append: turnParams.systemPrompt },
        permissionMode: spec.permissionMode,
        settingSources: [],
        settings: { plansDirectory: PROBE_PLANS_DIRECTORY },
        ...SETTINGS_DELIVERY,
        persistSession: false,
        env,
        pathToClaudeCodeExecutable: executable,
        mcpServers,
        ...MCP_SERVERS_DELIVERY,
        allowedTools,
        hooks,
        canUseTool: wrappedCanUseTool,
        abortController,
        includePartialMessages: false,
      },
    });
    for await (const msg of q) {
      rawMessages.push(summarizeSdkMessage(msg));
      emitSdkMessage(msg, callbacks, messageState);
      if (msg.type === "system" && msg.subtype === "init") {
        sessionId = msg.session_id;
        observedModel = msg.model;
        observedMode = msg.permissionMode;
      } else if (msg.type === "rate_limit_event" && msg.rate_limit_info.status === "rejected") {
        rateLimited = true;
      } else if (msg.type === "assistant" && msg.error === "rate_limit") {
        rateLimited = true;
      } else if (msg.type === "system" && msg.subtype === "session_state_changed" && msg.state === "idle") {
        input.close();
      } else if (msg.type === "result") {
        finalResult = msg;
        if (msg.is_error) {
          const text = msg.subtype === "success" ? msg.result : msg.errors.join("\n");
          if (isUsageLimitError(text) || Boolean(classifyEnvError(text))) {
            rateLimited = true;
            limitMessage = text;
          }
        }
        input.close();
      }
    }
  } catch (e) {
    if (rateLimited) {
      throw new ProbeEnvError(limitMessage ? (classifyEnvError(limitMessage) ?? limitMessage) : "Claude Code の利用枠上限に達しました（rate_limit_event）");
    }
    if (timedOut) throw new ProbeEnvError(`Claude Code の応答がタイムアウトしました (${opts.timeoutMs}ms)`);
    if (opts.signal.aborted) throw new ProbeEnvError("Claude Code プローブが中断されました");
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal.removeEventListener("abort", onAbort);
    input.close(true);
    q?.close();
  }

  const permissionDenials = (finalResult?.permission_denials ?? []).map((d) => d.tool_name).filter((n): n is string => typeof n === "string");
  return {
    sessionId,
    model: observedModel,
    permissionMode: observedMode,
    events,
    approvals,
    preToolUseCalls,
    canUseToolCalls,
    permissionDenials,
    rawMessages,
    resultSubtype: finalResult?.subtype ?? null,
    resultIsError: Boolean(finalResult?.is_error),
    rateLimited,
    limitMessage,
  };
}

/** Claude Code（Agent SDK）の MCP 実機疎通プローブを実行する */
export async function runClaudeProbe(server: ProbeServer, opts: ProbeRunOptions, deps: ClaudeProbeDeps = {}): Promise<ProviderProbeResult> {
  const started = Date.now();
  const executable = "executable" in deps ? deps.executable : resolveClaudeExecutable();
  const cliVer = "cliVersion" in deps ? (deps.cliVersion ?? null) : bundledClaudeVersion();
  if (!executable) return providerRes(cliVer, opts.model, [], started, "同梱の Claude Code バイナリが見つかりません");

  const queryFn = deps.query ?? query;
  const env = deps.env ?? agentEnv();
  const cases: ProbeCaseResult[] = [];
  let observedModel = opts.model;

  try {
    const runAndCheckLimit = async (prompt: string, permissionMode: PermissionMode) => {
      const obs = await runClaudeCase(queryFn, executable, env, server, opts, { prompt, permissionMode });
      if (obs.rateLimited) {
        throw new ProbeEnvError(obs.limitMessage ? (classifyEnvError(obs.limitMessage) ?? obs.limitMessage) : "Claude Code の利用枠上限に達しました");
      }
      return obs;
    };

    server.clearRecords();
    const autoObs = await runAndCheckLimit(PROBE_PROMPTS.coreAuto, "default");
    observedModel = opts.model ?? autoObs.model;
    cases.push(verifyClaudeCoreAuto(autoObs, server.calls, server.invalidInputs));

    server.clearRecords();
    const approvalObs = await runAndCheckLimit(PROBE_PROMPTS.coreApproval, "default");
    cases.push(verifyClaudeCoreApproval(approvalObs, server.calls));

    server.clearRecords();
    const extDefaultObs = await runAndCheckLimit(PROBE_PROMPTS.externalDefault, "default");
    cases.push(verifyClaudeExternalDefault(extDefaultObs, server.calls));

    server.clearRecords();
    const extPlanObs = await runAndCheckLimit(PROBE_PROMPTS.externalPlan, "plan");
    cases.push(verifyClaudeExternalPlan(extPlanObs, server.calls));

    const envNote = cases.some((c) => c.status === "env") ? "一部ケースでツールが呼び出されませんでした" : undefined;
    return providerRes(cliVer, observedModel, cases, started, envNote);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const envReason = envReasonOf(e, opts.signal);
    if (envReason && cases.length === 0) return providerRes(cliVer, observedModel, [], started, envReason);
    cases.push({
      id: "claude_session_error",
      title: "Agent SDK セッション実行",
      status: envReason ? "env" : "fail",
      checks: [{ name: "session", status: envReason ? "env" : "fail", detail: msg }],
      rawSummary: { error: msg },
    });
    return providerRes(cliVer, observedModel, cases, started, envReason ?? undefined);
  }
}
