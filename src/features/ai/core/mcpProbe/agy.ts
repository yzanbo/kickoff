// Antigravity CLI（agy / ACP）の実機疎通プローブ
import os from "node:os";
import path from "node:path";
import type { PermissionMode } from "@shared/settings/types";
import { permissionOnlyGate } from "@/features/ai/core/permissionMode";
import { acpEnv, configChoiceFor, currentChoice, mcpServersFor, modeFor } from "@/features/ai/core/providers/acp/config";
import { answerPermission, isRejection } from "@/features/ai/core/providers/acp/permissions";
import {
  ACP_AUTH_REQUIRED,
  ACP_PROTOCOL_VERSION,
  type InitializeResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionNotification,
  type SessionResponse,
  type SetConfigOptionResponse,
  type ToolCall,
} from "@/features/ai/core/providers/acp/protocol";
import { seatbeltPolicy } from "@/features/ai/core/providers/acp/sandbox";
import { createUnaskedWatch } from "@/features/ai/core/providers/acp/unasked";
import { createUpdateState, noteRejected, sessionUpdate } from "@/features/ai/core/providers/acp/updates";
import { TESTED_VERSION, geminiProvider } from "@/features/ai/core/providers/gemini/provider";
import { agySavedRulesProblem } from "@/features/ai/core/providers/gemini/rules";
import { CLIENT_INFO, cliVersion } from "@/features/ai/core/providers/shared/process";
import type { SessionRemoval } from "@/features/ai/core/providers/sessionRemoval";
import { StdioRpc, StdioRpcError, spawnStdio, type StdioSpawn } from "@/features/ai/core/providers/stdioRpc";
import { findExecutable } from "@/foundation/core/system/exec";
import { realPathLoose } from "@/foundation/core/system/paths";
import {
  verifyAgyCoreApproval,
  verifyAgyCoreAuto,
  verifyAgyExternalDefault,
  verifyAgyExternalPlan,
  type AgySessionObservation,
} from "./agyVerify";
import { combineStatuses, envReasonOf } from "./report";
import type { ProbeServer } from "./server";
import { CORE_SERVER_NAME, EXTERNAL_SERVER_NAME, type ProbeCaseResult, type ProbeRunOptions, type ProviderProbeResult } from "./types";
import { PROBE_PROMPTS, createProbeCallbacks, raceWithSignal } from "./verify";

/** テストから差し替える依存 */
export interface AgyProbeDeps {
  executable?: string | null;
  spawn?: StdioSpawn;
  savedRulesProblem?: () => string | null;
  cliVersion?: (executable: string) => Promise<string | null>;
  baseEnv?: Record<string, string | undefined>;
  /** 確かめで作った会話の消し方（省けば製品と同じ agy の正式な方法。テストの偽物の起動では消さない） */
  sessionRemoval?: SessionRemoval;
  /** 消せなかった会話の知らせ（省けば標準エラー） */
  warn?: (message: string) => void;
}

/** 止めた agy が終わるのを待つ長さ */
const EXIT_WAIT_MS = 10_000;

/** 確かめで作った会話を消す（流すたびに 4 件ずつたまらないように。消せなければ、手で消せるように ID を知らせる） */
async function removeProbeSession(removal: SessionRemoval, sessionId: string, warn: (message: string) => void): Promise<void> {
  const leftovers: string[] = [];
  let result = await removal.remove(sessionId, { stillUnused: () => true, relativesInUse: () => false, saveLeftovers: (ids) => void leftovers.push(...ids) });
  if (result.kind === "gone") {
    for (const id of leftovers) {
      const left = await removal.removeLeftover?.(id, sessionId);
      if (left && left.kind !== "gone") result = left;
    }
  }
  if (result.kind !== "gone") warn(`確かめで作った agy の会話を消せませんでした（${result.kind === "kept" ? result.reason : result.kind}）: ${[sessionId, ...leftovers].join(" ")}`);
}

const AGY_KEY_SPEC = { keyVars: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], apiKeyVar: "GEMINI_API_KEY" as const };

function makeSandboxPolicy(cwd: string, permissionMode: PermissionMode) {
  return seatbeltPolicy(
    { writableDirs: [realPathLoose(cwd)], readOnlyDirs: [], deniedReadDirs: [], unsandboxedCommands: [], proxyPort: null, store: null },
    {
      ownDirs: [path.join(os.homedir(), ".gemini"), path.join(os.homedir(), "Library", "Caches")].map(realPathLoose),
      planMode: permissionMode === "plan",
    },
  );
}

/** 1 ケース分の ACP セッションを実行し、生データと Kickoff 変換結果を収集する */
async function runAgySession(
  spawn: StdioSpawn,
  baseEnv: Record<string, string | undefined>,
  server: ProbeServer,
  opts: ProbeRunOptions,
  spec: { prompt: string; permissionMode: PermissionMode },
  removeSession: (sessionId: string) => Promise<void>,
): Promise<AgySessionObservation> {
  const env = acpEnv(baseEnv, {}, AGY_KEY_SPEC);
  const exemptDirs = [path.join(os.homedir(), ".gemini"), path.join(os.homedir(), "Library", "Caches"), env.TMPDIR || "/tmp"].map(realPathLoose);
  const watch = createUnaskedWatch({ cwd: opts.cwd, exemptDirs });
  const sandbox = makeSandboxPolicy(opts.cwd, spec.permissionMode);
  const state = createUpdateState([CORE_SERVER_NAME]);
  const remembered = new Set<string>();
  const denials: string[] = [];
  const rawPermissions: RequestPermissionRequest[] = [];
  const permissionResponses: RequestPermissionResponse[] = [];
  const unasked: string[] = [];

  const { callbacks, events, approvals } = createProbeCallbacks(async () => ({ action: "deny", message: "probe reject" }));
  const gate = permissionOnlyGate({ cb: callbacks, signal: opts.signal, permissionMode: spec.permissionMode });

  let sessionId: string | null = null;
  let closedReason: string | null = null;

  const onNotification = (method: string, raw: unknown) => {
    if (method !== "session/update") return;
    const p = raw as SessionNotification;
    if (sessionId && p.sessionId !== sessionId) return;
    const upd = p.update;
    sessionUpdate(upd as Record<string, unknown> & { sessionUpdate: string }, callbacks, state);
    const hit = watch.observe(upd);
    if (hit) unasked.push(hit);
  };

  const onServerRequest = async (method: string, raw: unknown) => {
    if (method !== "session/request_permission") throw new Error(`想定外の ACP 要求です: ${method}`);
    const req = raw as RequestPermissionRequest;
    rawPermissions.push(req);
    watch.requested(req.toolCall.toolCallId);
    const response = await answerPermission(
      // 外部 MCP を誤認させないため tools にはコア役だけを渡す
      { gate, signal: opts.signal, tools: [server.coreEndpoint], denied: (n) => denials.push(n), cwd: opts.cwd, permissionMode: spec.permissionMode, sandbox, remembered },
      req,
    );
    permissionResponses.push(response);
    if (isRejection(req, response)) noteRejected(state, "", req.toolCall.toolCallId);
    return response;
  };

  const proc = spawn(["acp", "--process-per-session"], { env, cwd: opts.cwd });
  const rpc = new StdioRpc(proc, onNotification, onServerRequest, (reason) => { closedReason = reason; }, {
    label: "Antigravity CLI",
    provider: "gemini",
    jsonrpc: true,
  });

  try {
    const init = await raceWithSignal(
      rpc.request<InitializeResponse>("initialize", {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: CLIENT_INFO,
      }),
      opts.signal,
      opts.timeoutMs,
      "agy initialize",
    );
    const mcpHttpSupported = Boolean(init.agentCapabilities?.mcpCapabilities?.http);
    const mcpServers = mcpServersFor([server.coreEndpoint, server.externalEndpoint], init.agentCapabilities);
    const session = await raceWithSignal(
      rpc.request<SessionResponse>("session/new", { cwd: opts.cwd, mcpServers }),
      opts.signal,
      opts.timeoutMs,
      "agy session/new",
    );
    sessionId = session.sessionId ?? null;
    if (!sessionId) throw new Error("agy が sessionId を返しませんでした");

    const mode = session.modes ? modeFor(session.modes.availableModes, spec.permissionMode) : null;
    const modeMissing = Boolean(session.modes && !mode);
    if (mode && mode !== session.modes?.currentModeId) {
      await raceWithSignal(rpc.request("session/set_mode", { sessionId, modeId: mode }), opts.signal, opts.timeoutMs, "agy session/set_mode");
    }

    let options = session.configOptions ?? [];
    let appliedModel = currentChoice(options, "model");
    const modelChoice = configChoiceFor(options, "model", opts.model);
    if (modelChoice) {
      const updated = await raceWithSignal(
        rpc.request<SetConfigOptionResponse>("session/set_config_option", { sessionId, ...modelChoice }),
        opts.signal,
        opts.timeoutMs,
        "agy set_config_option",
      ).catch(() => null);
      if (updated?.configOptions) {
        options = updated.configOptions;
        appliedModel = currentChoice(options, "model") ?? modelChoice.value;
      } else if (updated !== null) {
        appliedModel = modelChoice.value;
      }
    }

    const promptRes = await raceWithSignal(
      rpc.request<{ stopReason: string }>("session/prompt", { sessionId, prompt: [{ type: "text", text: spec.prompt }] }),
      opts.signal,
      opts.timeoutMs,
      "agy session/prompt",
    ).catch((e: unknown) => {
      if (opts.signal.aborted && sessionId) rpc.notify("session/cancel", { sessionId });
      throw e;
    });

    if (closedReason && !promptRes) throw new Error(closedReason);
    // tool_call と tool_call_update を結合した状態から読み取り系ツールを集め、分割通知の漏れと重複を防ぐ
    const readFiles: ToolCall[] = [...state.tools.values()].map((entry) => entry.call).filter((call) => call.kind === "read");
    return {
      mcpHttpSupported,
      modeMissing,
      events,
      approvals,
      rawPermissions,
      permissionResponses,
      readFiles,
      unasked,
      denials,
      stopReason: promptRes.stopReason ?? null,
      appliedModel,
    };
  } finally {
    rpc.close();
    if (sessionId && (await rpc.exited(EXIT_WAIT_MS))) await removeSession(sessionId);
  }
}

/** 採取済みリクエストを seatbeltPolicy 付き計画モードでリプレイする */
async function replayInPlanMode(server: ProbeServer, opts: ProbeRunOptions, request: RequestPermissionRequest) {
  const denials: string[] = [];
  const { callbacks, approvals } = createProbeCallbacks(async () => ({ action: "deny", message: "unexpected card" }));
  const gate = permissionOnlyGate({ cb: callbacks, signal: opts.signal, permissionMode: "plan" });
  const response = await answerPermission(
    { gate, signal: opts.signal, tools: [server.coreEndpoint], denied: (n) => denials.push(n), cwd: opts.cwd, permissionMode: "plan", sandbox: makeSandboxPolicy(opts.cwd, "plan"), remembered: new Set() },
    request,
  );
  return { response, approvals, denials };
}

function envProviderResult(cliVer: string | null, model: string | null, reason: string, started: number): ProviderProbeResult {
  return { provider: "agy", testedVersion: TESTED_VERSION, cliVersion: cliVer, model, status: "env", envReason: reason, cases: [], durationMs: Date.now() - started };
}

/** Antigravity CLI（agy）の MCP 実機疎通プローブを実行する */
export async function runAgyProbe(server: ProbeServer, opts: ProbeRunOptions, deps: AgyProbeDeps = {}): Promise<ProviderProbeResult> {
  const started = Date.now();
  const baseEnv = deps.baseEnv ?? process.env;
  const executable = deps.executable !== undefined ? deps.executable : deps.spawn ? "agy" : findExecutable(["agy"]);
  if (!executable) return envProviderResult(null, opts.model, "agy CLI が見つかりません", started);

  const ver = deps.cliVersion ? await deps.cliVersion(executable) : await cliVersion(executable);
  const rulesProblem = (deps.savedRulesProblem ?? agySavedRulesProblem)();
  if (rulesProblem) return envProviderResult(ver, opts.model, rulesProblem, started);

  const spawn = deps.spawn ?? spawnStdio(executable);
  const removal = deps.sessionRemoval ?? (deps.spawn ? undefined : geminiProvider({ env: baseEnv }).sessionRemoval);
  const warn = deps.warn ?? ((message) => void process.stderr.write(`${message}\n`));
  const removeSession = async (sessionId: string) => {
    if (removal) await removeProbeSession(removal, sessionId, warn).catch((e: unknown) => warn(`確かめで作った agy の会話を消せませんでした（${e instanceof Error ? e.message : String(e)}）: ${sessionId}`));
  };
  const cases: ProbeCaseResult[] = [];
  let capturedExternalRequest: RequestPermissionRequest | null = null;
  let lastModel = opts.model;

  try {
    server.clearRecords();
    const autoObs = await runAgySession(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.coreAuto, permissionMode: "default" }, removeSession);
    lastModel = autoObs.appliedModel;
    cases.push(verifyAgyCoreAuto(autoObs, server.calls, server.invalidInputs));

    server.clearRecords();
    const approvalObs = await runAgySession(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.coreApproval, permissionMode: "default" }, removeSession);
    cases.push(verifyAgyCoreApproval(approvalObs, server.calls));

    server.clearRecords();
    const extDefaultObs = await runAgySession(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.externalDefault, permissionMode: "default" }, removeSession);
    capturedExternalRequest =
      extDefaultObs.rawPermissions.find((req) => (req.toolCall.rawInput as Record<string, unknown> | undefined)?.ServerName === EXTERNAL_SERVER_NAME) ??
      extDefaultObs.rawPermissions[0] ??
      null;
    cases.push(verifyAgyExternalDefault(extDefaultObs, server.calls));

    server.clearRecords();
    const extPlanObs = await runAgySession(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.externalPlan, permissionMode: "plan" }, removeSession);
    const replayed = capturedExternalRequest ? await replayInPlanMode(server, opts, capturedExternalRequest) : null;
    cases.push(verifyAgyExternalPlan({ session: extPlanObs, serverCalls: server.calls, capturedRequest: capturedExternalRequest, replayResponse: replayed?.response ?? null, replayApprovals: replayed?.approvals ?? [], replayDenials: replayed?.denials ?? [] }));

    const status = combineStatuses(cases.map((c) => c.status));
    return { provider: "agy", testedVersion: TESTED_VERSION, cliVersion: ver, model: lastModel, status, ...(status === "env" ? { envReason: "一部ケースでツールが呼び出されませんでした" } : {}), cases, durationMs: Date.now() - started };
  } catch (e) {
    if (e instanceof StdioRpcError && e.code === ACP_AUTH_REQUIRED) {
      return envProviderResult(ver, lastModel, `agy にログインしていません: ${e.message}`, started);
    }
    const msg = e instanceof Error ? e.message : String(e);
    const envReason = envReasonOf(e, opts.signal);
    if (envReason && cases.length === 0) return envProviderResult(ver, lastModel, envReason, started);
    cases.push({
      id: "agy_session_error",
      title: "ACP セッション実行",
      status: envReason ? "env" : "fail",
      checks: [{ name: "session", status: envReason ? "env" : "fail", detail: msg }],
      rawSummary: { error: msg },
    });
    const status = combineStatuses(cases.map((c) => c.status));
    return { provider: "agy", testedVersion: TESTED_VERSION, cliVersion: ver, model: lastModel, status, ...(envReason ? { envReason } : {}), cases, durationMs: Date.now() - started };
  }
}
