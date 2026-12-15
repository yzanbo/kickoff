// Codex（codex app-server）の実機疎通プローブ
import type { PermissionMode } from "@shared/settings/types";
import { permissionOnlyGate } from "@/features/ai/core/permissionMode";
import { createApprovalHandler } from "@/features/ai/core/providers/codex/approvals";
import {
  CODEX_APPROVAL_POLICY,
  CODEX_APPROVALS_REVIEWER,
  CODEX_MCP_TOOL_TIMEOUT_S,
  appServerLaunch,
  mcpServerOverrides,
  trustedFolder,
  turnInput,
} from "@/features/ai/core/providers/codex/config";
import { createItemState, itemCompleted, itemStarted } from "@/features/ai/core/providers/codex/items";
import {
  BUILTIN_PERMISSIONS,
  CODEX_STANDARD_SERVICE_TIER,
  TESTED_VERSION,
  type AccountResponse,
  type ElicitationParams,
  type McpServerStatusUpdatedNotification,
  type ThreadItem,
  type ThreadResponse,
  type ThreadStartParams,
  type Turn,
  type TurnError,
  type TurnStartParams,
} from "@/features/ai/core/providers/codex/protocol";
import { openSession } from "@/features/ai/core/providers/codex/session";
import { cliVersion } from "@/features/ai/core/providers/shared/process";
import { spawnStdio, type StdioProcess, type StdioRpc, type StdioSpawn } from "@/features/ai/core/providers/stdioRpc";
import { findExecutable } from "@/foundation/core/system/exec";
import { realPathLoose } from "@/foundation/core/system/paths";
import {
  verifyCodexCoreApproval,
  verifyCodexCoreAuto,
  verifyCodexExternalDefault,
  verifyCodexExternalPlan,
  type CodexTurnObservation,
} from "./codexVerify";
import { classifyEnvError, combineStatuses, envReasonOf } from "./report";
import type { ProbeServer } from "./server";
import { EXTERNAL_SERVER_NAME, ProbeEnvError, type ProbeCaseResult, type ProbeRunOptions, type ProviderProbeResult } from "./types";
import { PROBE_PROMPTS, createProbeCallbacks, minimalTurnParams, raceWithSignal } from "./verify";

/** テストから差し替える依存 */
export interface CodexProbeDeps {
  executable?: string | null;
  spawn?: StdioSpawn;
  cliVersion?: (executable: string) => Promise<string | null>;
  baseEnv?: Record<string, string | undefined>;
}

const providerRes = (cliVer: string | null, model: string | null, cases: ProbeCaseResult[], started: number, envReason?: string): ProviderProbeResult => {
  const status = cases.length === 0 ? "env" : combineStatuses(cases.map((c) => c.status));
  return { provider: "codex", testedVersion: TESTED_VERSION, cliVersion: cliVer, model, status, ...(envReason ? { envReason } : {}), cases, durationMs: Date.now() - started };
};

function wrapSpawnTracking(baseSpawn: StdioSpawn): { spawn: StdioSpawn; killLatest: () => void } {
  let latest: StdioProcess | null = null;
  return { spawn: (args, opts) => (latest = baseSpawn(args, opts)), killLatest: () => latest?.kill() };
}

/** タイムアウト・中断後に遅れて完了した openSession の RPC も確実に閉じる */
async function openCodexRpc(
  sessionOpts: Parameters<typeof openSession>[0],
  tracked: ReturnType<typeof wrapSpawnTracking>,
  opts: ProbeRunOptions,
  label: string,
): Promise<StdioRpc> {
  let settled = false;
  const promise = openSession(sessionOpts);
  promise.then(
    (late) => {
      if (settled) late.close();
    },
    () => {},
  );
  try {
    return await raceWithSignal(promise, opts.signal, opts.timeoutMs, label);
  } catch (e) {
    settled = true;
    tracked.killLatest();
    throw e;
  }
}

/** 事前チェックとしてサブスク認証のログイン状態を確認する */
async function checkCodexAccount(spawn: StdioSpawn, baseEnv: Record<string, string | undefined>, opts: ProbeRunOptions): Promise<string | null> {
  const { args, env } = appServerLaunch(baseEnv, {});
  const tracked = wrapSpawnTracking(spawn);
  let rpc: StdioRpc | null = null;
  try {
    rpc = await openCodexRpc({ spawn: tracked.spawn, args, env, cwd: realPathLoose(opts.cwd) }, tracked, opts, "codex account/read");
    const res = await raceWithSignal(rpc.request<AccountResponse>("account/read", {}), opts.signal, opts.timeoutMs, "codex account/read");
    return res.account ? null : "Codex にログインしていません（codex login を実行してください）";
  } finally {
    rpc?.close();
    tracked.killLatest();
  }
}

/** 1 ケース分の Codex セッション（ephemeral: true）を実行する */
async function runCodexTurnProbe(
  spawn: StdioSpawn,
  baseEnv: Record<string, string | undefined>,
  server: ProbeServer,
  opts: ProbeRunOptions,
  spec: { prompt: string; permissionMode: PermissionMode },
): Promise<CodexTurnObservation> {
  const cwd = realPathLoose(opts.cwd);
  const { args, env } = appServerLaunch(baseEnv, {});
  const tracked = wrapSpawnTracking(spawn);
  const state = createItemState();
  const items = new Map<string, ThreadItem>();
  const rawItems: { phase: "started" | "completed"; item: ThreadItem }[] = [];
  const elicitations: ElicitationParams[] = [];
  const serverRequests: CodexTurnObservation["serverRequests"] = [];
  const startupStatuses: McpServerStatusUpdatedNotification[] = [];
  const steers: string[] = [];
  const { callbacks, events, approvals } = createProbeCallbacks(async () => ({ action: "deny", message: "probe reject" }));
  const gate = permissionOnlyGate({ cb: callbacks, signal: opts.signal, permissionMode: spec.permissionMode });
  const turnParams = minimalTurnParams({ cwd, prompt: spec.prompt, permissionMode: spec.permissionMode, gate, tools: [server.coreEndpoint], model: opts.model });

  let threadId = "";
  let turnId = "";
  let lastError: TurnError | null = null;
  let finish!: (turn: Turn) => void;
  const done = new Promise<Turn>((resolve) => (finish = resolve));

  const onNotification = (method: string, raw: unknown) => {
    if (method === "mcpServer/startupStatus/updated") {
      if (raw && typeof raw === "object") startupStatuses.push(raw as McpServerStatusUpdatedNotification);
      return;
    }
    if (!raw || typeof raw !== "object") return;
    const p = raw as Record<string, unknown> & { threadId?: string };
    if (threadId && p.threadId && p.threadId !== threadId) return;
    if (method === "turn/started") turnId ||= (p.turn as Turn).id;
    else if (method === "turn/completed") {
      const turn = p.turn as Turn;
      if (!turnId || turn.id === turnId) finish(turn);
    } else if (method === "error") {
      const err = p.error as TurnError | undefined;
      if (!p.willRetry && err) lastError = err;
    } else if (method === "item/started" || method === "item/completed") {
      const item = p.item as ThreadItem;
      const phase = method === "item/started" ? "started" : "completed";
      items.set(item.id, item);
      rawItems.push({ phase, item });
      (phase === "started" ? itemStarted : itemCompleted)(item, callbacks, state);
    }
  };

  const approvalHandler = createApprovalHandler({ params: turnParams, cb: callbacks, signal: opts.signal, items, steer: (t) => steers.push(t), approvedWrites: new Set() });
  let rpc: StdioRpc | null = null;
  try {
    rpc = await openCodexRpc(
      {
        spawn: tracked.spawn,
        args,
        env,
        cwd,
        onNotification,
        onServerRequest: async (method, params) => {
          if (method === "mcpServer/elicitation/request") elicitations.push(params as ElicitationParams);
          try {
            const response = await approvalHandler(method, params);
            serverRequests.push({ method, params, response });
            return response;
          } catch (e) {
            serverRequests.push({ method, params, error: e instanceof Error ? e.message : String(e) });
            throw e;
          }
        },
        onClosed: (reason) => finish({ id: turnId, status: "failed", error: { message: reason, codexErrorInfo: null, additionalDetails: null } }),
      },
      tracked,
      opts,
      "codex openSession",
    );

    const permissions = spec.permissionMode === "plan" ? BUILTIN_PERMISSIONS.readOnly : BUILTIN_PERMISSIONS.workspace;
    const opened = await raceWithSignal(
      rpc.request<ThreadResponse>("thread/start", {
        ephemeral: true,
        model: opts.model,
        cwd,
        approvalPolicy: CODEX_APPROVAL_POLICY,
        approvalsReviewer: CODEX_APPROVALS_REVIEWER,
        permissions,
        developerInstructions: turnParams.systemPrompt,
        config: {
          ...mcpServerOverrides([server.coreEndpoint], spec.permissionMode),
          // 外部 MCP は既定承認モード上書きを省略し、既定動作を確認する
          [`mcp_servers.${EXTERNAL_SERVER_NAME}`]: { url: server.externalEndpoint.url, http_headers: { ...server.externalEndpoint.headers }, tool_timeout_sec: CODEX_MCP_TOOL_TIMEOUT_S },
          ...trustedFolder(cwd),
        },
      } satisfies ThreadStartParams),
      opts.signal,
      opts.timeoutMs,
      "codex thread/start",
    );
    threadId = opened.thread.id;

    const started = await raceWithSignal(
      rpc.request<{ turn: Turn }>("turn/start", {
        threadId,
        input: turnInput({ prompt: spec.prompt }),
        approvalPolicy: CODEX_APPROVAL_POLICY,
        approvalsReviewer: CODEX_APPROVALS_REVIEWER,
        permissions,
        model: opts.model,
        serviceTier: CODEX_STANDARD_SERVICE_TIER,
      } satisfies TurnStartParams),
      opts.signal,
      opts.timeoutMs,
      "codex turn/start",
    );
    turnId ||= started.turn.id;

    const turn = await raceWithSignal(done, opts.signal, opts.timeoutMs, "codex turn/completed");
    const effectiveError = turn.error ?? lastError;
    if (turn.status !== "completed") {
      if (opts.signal.aborted) throw new ProbeEnvError("Codex プローブが中断されました");
      if (effectiveError?.codexErrorInfo === "usageLimitExceeded") {
        throw new ProbeEnvError(classifyEnvError(`usageLimitExceeded: ${effectiveError.message}`) ?? `利用枠上限に達しました: ${effectiveError.message}`);
      }
      const envReason = effectiveError ? classifyEnvError(effectiveError.message) : null;
      if (envReason) throw new ProbeEnvError(envReason);
    }
    return { threadId, model: opened.model, turn, lastError, events, approvals, elicitations, serverRequests, startupStatuses, rawItems, steers };
  } finally {
    rpc?.close();
    tracked.killLatest();
  }
}

/** 採取済み elicitation を計画モードの createApprovalHandler へリプレイする */
async function replayCodexElicitationInPlan(server: ProbeServer, opts: ProbeRunOptions, elicitation: ElicitationParams) {
  const { callbacks, approvals } = createProbeCallbacks(async () => ({ action: "deny", message: "probe plan reject" }));
  const gate = permissionOnlyGate({ cb: callbacks, signal: opts.signal, permissionMode: "plan" });
  const params = minimalTurnParams({ cwd: opts.cwd, prompt: "", permissionMode: "plan", gate, tools: [server.coreEndpoint], model: opts.model });
  const handler = createApprovalHandler({ params, cb: callbacks, signal: opts.signal, items: new Map(), steer: () => {}, approvedWrites: new Set() });
  const response = (await handler("mcpServer/elicitation/request", elicitation)) as { action?: string };
  return { response, approvals };
}

/** Codex（codex app-server）の MCP 実機疎通プローブを実行する */
export async function runCodexProbe(server: ProbeServer, opts: ProbeRunOptions, deps: CodexProbeDeps = {}): Promise<ProviderProbeResult> {
  const started = Date.now();
  const baseEnv = deps.baseEnv ?? process.env;
  const executable = deps.executable !== undefined ? deps.executable : deps.spawn ? "codex" : findExecutable(["codex"]);
  if (!executable) return providerRes(null, opts.model, [], started, "codex CLI が見つかりません");

  const ver = deps.cliVersion ? await deps.cliVersion(executable) : await cliVersion(executable);
  const spawn = deps.spawn ?? spawnStdio(executable);
  const cases: ProbeCaseResult[] = [];
  let observedModel = opts.model;

  try {
    const accountProblem = await checkCodexAccount(spawn, baseEnv, opts);
    if (accountProblem) return providerRes(ver, observedModel, [], started, accountProblem);

    server.clearRecords();
    const autoObs = await runCodexTurnProbe(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.coreAuto, permissionMode: "default" });
    observedModel = opts.model ?? autoObs.model;
    cases.push(verifyCodexCoreAuto(autoObs, server.calls, server.invalidInputs));

    server.clearRecords();
    const approvalObs = await runCodexTurnProbe(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.coreApproval, permissionMode: "default" });
    cases.push(verifyCodexCoreApproval(approvalObs, server.calls));

    server.clearRecords();
    const extDefaultObs = await runCodexTurnProbe(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.externalDefault, permissionMode: "default" });
    const capturedElicitation = extDefaultObs.elicitations.find((e) => e.serverName === EXTERNAL_SERVER_NAME) ?? extDefaultObs.elicitations[0] ?? null;
    cases.push(verifyCodexExternalDefault(extDefaultObs, server.calls));

    server.clearRecords();
    const extPlanObs = await runCodexTurnProbe(spawn, baseEnv, server, opts, { prompt: PROBE_PROMPTS.externalPlan, permissionMode: "plan" });
    const replayed = capturedElicitation ? await replayCodexElicitationInPlan(server, opts, capturedElicitation) : null;
    cases.push(verifyCodexExternalPlan({ session: extPlanObs, serverCalls: server.calls, capturedElicitation, replayResponse: replayed?.response ?? null, replayApprovals: replayed?.approvals ?? [] }));

    const envNote = cases.some((c) => c.status === "env") ? "一部ケースでツールが呼び出されませんでした" : undefined;
    return providerRes(ver, observedModel, cases, started, envNote);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const envReason = envReasonOf(e, opts.signal);
    if (envReason && cases.length === 0) return providerRes(ver, observedModel, [], started, envReason);
    cases.push({
      id: "codex_session_error",
      title: "app-server セッション実行",
      status: envReason ? "env" : "fail",
      checks: [{ name: "session", status: envReason ? "env" : "fail", detail: msg }],
      rawSummary: { error: msg },
    });
    return providerRes(ver, observedModel, cases, started, envReason ?? undefined);
  }
}
