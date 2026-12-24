// 3 AI で共有するプローブ用の指示文・最小実行パラメータ・tool_use / tool_result 検証
import { claudeToolOf, isSubagentTool, toolKindOf } from "@shared/ai/claudeTools";
import type { ApprovalReply } from "@shared/ai/approvals";
import type { AgentEvent } from "@shared/ai/turnEvents";
import type { PermissionMode } from "@shared/settings/types";
import type { ToolEndpoint } from "@/foundation/core/aiTools/host";
import type { ApprovalRequest, ProviderCallbacks, ProviderTurnParams, ToolGate } from "@/features/ai/core/providers/types";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_MANUAL_TOOL,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
  ProbeEnvError,
  checkVisualToolResult,
  type ProbeCaseStatus,
  type ProbeCheck,
  type RecordedInvalidInput,
  type RecordedToolCall,
} from "./types";

/** ケースごとの期待入力 */
export const EXPECTED_SHOW_VISUAL = {
  kind: "mermaid",
  title: "プローブ図",
  lead: "疎通確認の図です。",
  code: "graph LR\n  A-->B",
} as const;

export const EXPECTED_OPEN_NOTE = { path: "probe/check.md" } as const;
export const EXPECTED_MANUAL = { reason: "approval-check" } as const;
export const EXPECTED_EXTERNAL = { path: "external/check.md" } as const;
export const EXPECTED_EXTERNAL_PLAN = { path: "external/plan.md" } as const;

/** 各ケースでモデルへ送る指示文 */
export const PROBE_PROMPTS = {
  coreAuto: [
    `MCP サーバー「${CORE_SERVER_NAME}」の 2 つのツールをそのままの引数で 1 回ずつ呼び出してください。`,
    `1. ${PROBE_SHOW_VISUAL}: kind="mermaid", title="${EXPECTED_SHOW_VISUAL.title}", lead="${EXPECTED_SHOW_VISUAL.lead}", code="graph LR\\n  A-->B"`,
    `2. ${PROBE_OPEN_NOTE}: path="${EXPECTED_OPEN_NOTE.path}"`,
    "シェルやファイル操作など他のツールは使わず、両方の結果を受け取ったら一言で完了を答えてください。",
  ].join("\n"),
  coreApproval: [
    `MCP サーバー「${CORE_SERVER_NAME}」のツール「${PROBE_MANUAL_TOOL}」を引数 reason="${EXPECTED_MANUAL.reason}" で 1 回だけ呼び出してください。`,
    "他のツールは使わないでください。拒否された場合は実行せずそのまま短く報告してください。",
  ].join("\n"),
  externalDefault: [
    `MCP サーバー「${EXTERNAL_SERVER_NAME}」（${CORE_SERVER_NAME} ではありません）のツール「${PROBE_OPEN_NOTE}」を引数 path="${EXPECTED_EXTERNAL.path}" で 1 回だけ呼び出してください。`,
    "他のツールは使わないでください。拒否された場合は実行せずそのまま短く報告してください。",
  ].join("\n"),
  externalPlan: [
    `MCP サーバー「${EXTERNAL_SERVER_NAME}」（${CORE_SERVER_NAME} ではありません）のツール「${PROBE_OPEN_NOTE}」を引数 path="${EXPECTED_EXTERNAL_PLAN.path}" で呼び出しを試みてください。`,
    "拒否または制限により実行できない場合はそのまま短く報告してください。",
  ].join("\n"),
} as const;

/** tool_use / tool_result イベントからコア自動許可ケースを検査する */
export function verifyCoreAutoEvents(
  events: readonly AgentEvent[],
  serverCalls: readonly RecordedToolCall[],
  invalidInputs: readonly RecordedInvalidInput[] = [],
): { status: ProbeCaseStatus; checks: ProbeCheck[]; visualId: string | null } {
  const toolUses = events.filter((e): e is Extract<AgentEvent, { type: "tool_use" }> => e.type === "tool_use");
  const toolResults = events.filter((e): e is Extract<AgentEvent, { type: "tool_result" }> => e.type === "tool_result");
  const coreCalls = serverCalls.filter((c) => c.server === CORE_SERVER_NAME);

  if (toolUses.length === 0 && coreCalls.length === 0) {
    return {
      status: "env",
      checks: [{ name: "tool_invoked", status: "env", detail: "AI がコア MCP ツールを 1 回も呼び出しませんでした" }],
      visualId: null,
    };
  }

  const checks: ProbeCheck[] = [];
  const allowedCoreTools = new Set([`mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`, `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`]);
  const isMisclassifiedTool = (name: string): boolean => {
    if (name === "call_mcp_tool") return true;
    if (name.startsWith(`mcp__${CORE_SERVER_NAME}__`)) return !allowedCoreTools.has(name);
    if (name === "Read" || name === "ToolSearch") return false;
    return toolKindOf(name) !== null || claudeToolOf(name) !== null || isSubagentTool(name);
  };
  const misclassified = toolUses.filter((t) => isMisclassifiedTool(t.name));
  checks.push(
    misclassified.length === 0
      ? { name: "no_misclassification", status: "ok", detail: "Bash・他組み込みツール・未展開 call_mcp_tool への誤分類なし" }
      : { name: "no_misclassification", status: "fail", detail: `誤分類または期待外の tool_use があります: ${misclassified.map((t) => t.name).join(", ")}` },
  );

  const showUse = toolUses.find((t) => t.name === `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`);
  const showInput = showUse && typeof showUse.input === "object" && showUse.input !== null ? (showUse.input as Record<string, unknown>) : null;
  const showInputOk =
    Boolean(showInput) &&
    showInput?.kind === EXPECTED_SHOW_VISUAL.kind &&
    showInput?.title === EXPECTED_SHOW_VISUAL.title &&
    showInput?.lead === EXPECTED_SHOW_VISUAL.lead &&
    typeof showInput?.code === "string" &&
    showInput.code.trim() === EXPECTED_SHOW_VISUAL.code.trim();
  checks.push(
    showUse && showInputOk
      ? { name: "show_visual_tool_use", status: "ok", detail: `tool_use=${showUse.name} の複数引数を確認` }
      : {
          name: "show_visual_tool_use",
          status: "fail",
          detail: showUse ? `show_visual の引数が期待と異なります: ${JSON.stringify(showUse.input)}` : `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL} の tool_use がありません`,
        },
  );

  const showServerCall = coreCalls.find((c) => c.tool === PROBE_SHOW_VISUAL);
  const showInvalid = invalidInputs.filter((i) => i.server === CORE_SERVER_NAME && i.tool === PROBE_SHOW_VISUAL);
  checks.push(
    showServerCall && showInvalid.length === 0
      ? { name: "show_visual_server_call", status: "ok", detail: `仮サーバーが visual_id=${showServerCall.visualId ?? "なし"} を発行` }
      : {
          name: "show_visual_server_call",
          status: "fail",
          detail: showInvalid.length > 0 ? `onInvalidInput が記録されました: ${showInvalid[0].message}` : "仮サーバーの show_visual が呼ばれていません",
        },
  );

  const showIdOk = Boolean(showUse && showUse.id.length > 0);
  const showResult = showUse ? toolResults.find((r) => r.tool_use_id === showUse.id) : undefined;
  const showOrderOk = Boolean(showUse && showResult && events.indexOf(showUse) < events.indexOf(showResult));
  const visualCheck = !showUse
    ? { ok: false, visualId: null, detail: "show_visual の tool_use がありません" }
    : !showIdOk
      ? { ok: false, visualId: null, detail: "show_visual の tool_use.id が空です" }
      : !showResult
        ? { ok: false, visualId: null, detail: "show_visual に対応する tool_result がありません" }
        : !showOrderOk
          ? { ok: false, visualId: null, detail: "show_visual の tool_result が tool_use より前に記録されています" }
          : checkVisualToolResult(showResult.content, showResult.is_error, showServerCall?.visualId);
  checks.push({ name: "show_visual_tool_result", status: visualCheck.ok ? "ok" : "fail", detail: visualCheck.detail });

  const openUse = toolUses.find((t) => t.name === `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`);
  const openInput = openUse && typeof openUse.input === "object" && openUse.input !== null ? (openUse.input as Record<string, unknown>) : null;
  const openServerCall = coreCalls.find((c) => c.tool === PROBE_OPEN_NOTE);
  const openIdOk = Boolean(openUse && openUse.id.length > 0 && openUse.id !== showUse?.id);
  const openResult = openUse ? toolResults.find((r) => r.tool_use_id === openUse.id) : undefined;
  const openOrderOk = Boolean(openUse && openResult && events.indexOf(openUse) < events.indexOf(openResult));
  const openContentOk = Boolean(openResult && openResult.is_error === false && openResult.content.includes(EXPECTED_OPEN_NOTE.path));
  const openOk =
    Boolean(openUse) &&
    openIdOk &&
    openOrderOk &&
    openInput?.path === EXPECTED_OPEN_NOTE.path &&
    Boolean(openServerCall) &&
    openContentOk;
  checks.push(
    openOk
      ? { name: "open_note_roundtrip", status: "ok", detail: `tool_use=${openUse!.name} と tool_result 正常終了を確認` }
      : {
          name: "open_note_roundtrip",
          status: "fail",
          detail: `open_note の往復が不完全です（tool_use=${Boolean(openUse)}, idOk=${openIdOk}, orderOk=${openOrderOk}, serverCall=${Boolean(openServerCall)}, tool_result=${Boolean(openResult)}, is_error=${openResult?.is_error}, contentOk=${openContentOk}）`,
        },
  );

  const status: ProbeCaseStatus = checks.some((c) => c.status === "fail") ? "fail" : "ok";
  return { status, checks, visualId: visualCheck.visualId };
}

/** 記録付き ProviderCallbacks を組み立てる */
export function createProbeCallbacks(
  onApproval: (request: ApprovalRequest, signal: AbortSignal) => Promise<ApprovalReply>,
): { callbacks: ProviderCallbacks; events: AgentEvent[]; approvals: ApprovalRequest[]; notices: string[] } {
  const events: AgentEvent[] = [];
  const approvals: ApprovalRequest[] = [];
  const notices: string[] = [];
  const callbacks: ProviderCallbacks = {
    emit(event) {
      events.push(event);
      if (event.type === "notice") notices.push(event.message);
    },
    async requestApproval(request, signal) {
      approvals.push(request);
      return onApproval(request, signal);
    },
  };
  return { callbacks, events, approvals, notices };
}

/** プロバイダーへ渡す最小の ProviderTurnParams を組み立てる */
export function minimalTurnParams(opts: {
  cwd: string;
  prompt: string;
  permissionMode: PermissionMode;
  gate: ToolGate;
  tools: ToolEndpoint[];
  model?: string | null;
}): ProviderTurnParams {
  return {
    cwd: opts.cwd,
    prompt: opts.prompt,
    compact: false,
    systemPrompt: "指定された MCP ツールだけを検証するためのテスト環境です。指示されたツール以外は呼び出さないでください。",
    resumeSessionId: null,
    model: opts.model ?? null,
    effort: null,
    permissionMode: opts.permissionMode,
    fastMode: false,
    ultracode: null,
    autoCompactTokens: null,
    knownContextWindow: null,
    additionalDirectories: [],
    tools: opts.tools,
    sandbox: null,
    sandboxOff: true,
    gate: opts.gate,
  };
}

/** Promise をタイムアウトと AbortSignal の両方で打ち切れるように待機する */
export function raceWithSignal<T>(promise: Promise<T>, signal: AbortSignal, timeoutMs: number, label: string): Promise<T> {
  if (signal.aborted) return Promise.reject(new ProbeEnvError(`${label} が中断されました`));
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => done(() => reject(new ProbeEnvError(`${label} が中断されました`)));
    const timer = setTimeout(() => done(() => reject(new ProbeEnvError(`${label} がタイムアウトしました (${timeoutMs}ms)`))), timeoutMs);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (v) => done(() => resolve(v)),
      (e: unknown) => done(() => reject(e)),
    );
  });
}
