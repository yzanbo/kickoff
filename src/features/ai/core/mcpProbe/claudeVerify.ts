// Claude Code（Agent SDK）プローブの検証ロジック（純粋関数）
import type { AgentEvent } from "@shared/ai/turnEvents";
import type { ApprovalRequest } from "@/features/ai/core/providers/types";
import { finalizeCase } from "./report";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_MANUAL_TOOL,
  PROBE_OPEN_NOTE,
  PROBE_SHOW_VISUAL,
  type ProbeCaseResult,
  type ProbeCheck,
  type RecordedInvalidInput,
  type RecordedToolCall,
} from "./types";
import { EXPECTED_EXTERNAL, EXPECTED_MANUAL, verifyCoreAutoEvents } from "./verify";

/** 1 回の Claude Code query 実行から集めた観測データ */
export interface ClaudeTurnObservation {
  sessionId: string | null;
  model: string | null;
  permissionMode: string | null;
  events: AgentEvent[];
  approvals: ApprovalRequest[];
  preToolUseCalls: { toolName: string; toolInput: unknown }[];
  canUseToolCalls: { toolName: string; input: unknown; behavior: string }[];
  permissionDenials: string[];
  rawMessages: unknown[];
  resultSubtype: string | null;
  resultIsError: boolean;
}

function permissionModeChecks(obs: ClaudeTurnObservation, expected: "default" | "plan"): ProbeCheck[] {
  if (obs.permissionMode === null || obs.permissionMode === expected) return [];
  return [{ name: "permission_mode_matched", status: "fail", detail: `permissionMode が期待（${expected}）と異なります: ${obs.permissionMode}` }];
}

/**
 * 呼び出しを試みたかの見分けに数えるツール（MCP と、MCP の誤分類先の Bash）。
 * ToolSearch（遅延読み込みのツールの定義を読むだけ）・計画モードの Write（計画のファイル）・ExitPlanMode は、
 * 実機でツールを控えたときにも出るため数えない（数えると「呼ばなかった」が合格や NG に化ける）
 */
function isProbeTarget(name: string): boolean {
  return name.startsWith("mcp__") || name === "Bash";
}

/** 呼び出しの試みに数える tool_use・canUseTool・permission_denials（isProbeTarget のものだけ） */
function probeAttempts(obs: ClaudeTurnObservation) {
  return {
    toolUses: obs.events.filter((e): e is Extract<AgentEvent, { type: "tool_use" }> => e.type === "tool_use" && isProbeTarget(e.name)),
    canUseToolCalls: obs.canUseToolCalls.filter((c) => isProbeTarget(c.toolName)),
    permissionDenials: obs.permissionDenials.filter(isProbeTarget),
  };
}

function hasNonEmptyPreToolInput(obs: ClaudeTurnObservation, toolName: string): boolean {
  return obs.preToolUseCalls.some((c) => c.toolName === toolName && c.toolInput !== null && typeof c.toolInput === "object" && Object.keys(c.toolInput).length > 0);
}

/** コア MCP 自動許可ケース（allowedTools 自動通過・PreToolUse・tool_use / tool_result の visual_id）を検証する */
export function verifyClaudeCoreAuto(
  obs: ClaudeTurnObservation,
  serverCalls: readonly RecordedToolCall[],
  invalidInputs: readonly RecordedInvalidInput[],
): ProbeCaseResult {
  const modeChecks = permissionModeChecks(obs, "default");
  const eventCheck = verifyCoreAutoEvents(obs.events, serverCalls, invalidInputs);
  const earlyBlocks = obs.canUseToolCalls.length > 0 || obs.permissionDenials.length > 0 || obs.resultIsError || modeChecks.length > 0;
  if (eventCheck.status === "env" && !earlyBlocks) {
    return finalizeCase(
      "core_auto",
      "コア MCP 自動許可（show_visual・open_note）",
      eventCheck.checks,
      { model: obs.model, permissionMode: obs.permissionMode, resultSubtype: obs.resultSubtype },
      obs.rawMessages,
    );
  }

  const showName = `mcp__${CORE_SERVER_NAME}__${PROBE_SHOW_VISUAL}`;
  const openName = `mcp__${CORE_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
  const preNames = obs.preToolUseCalls.map((c) => c.toolName);

  const checks: ProbeCheck[] = [
    ...modeChecks,
    !obs.resultIsError
      ? { name: "result_not_error", status: "ok", detail: "Claude Code result が正常終了しました" }
      : { name: "result_not_error", status: "fail", detail: `Claude Code result がエラー終了しました: ${obs.resultSubtype ?? "unknown"}` },
    obs.canUseToolCalls.length === 0 && obs.approvals.length === 0
      ? { name: "allowed_tools_auto_pass", status: "ok", detail: "allowedTools により canUseTool・承認カードなしで通過" }
      : {
          name: "allowed_tools_auto_pass",
          status: "fail",
          detail: `自動許可ツールで canUseTool / 承認カードが呼ばれました（canUseTool=${obs.canUseToolCalls.length}, approvals=${obs.approvals.length}）`,
        },
    hasNonEmptyPreToolInput(obs, showName) && hasNonEmptyPreToolInput(obs, openName)
      ? { name: "pre_tool_use_observed", status: "ok", detail: `PreToolUse で ${showName} / ${openName} と引数を観測` }
      : { name: "pre_tool_use_observed", status: "fail", detail: `PreToolUse に期待ツールまたは入力がありません: ${JSON.stringify(preNames)}` },
    ...eventCheck.checks,
  ];

  return finalizeCase(
    "core_auto",
    "コア MCP 自動許可（show_visual・open_note）",
    checks,
    {
      model: obs.model,
      permissionMode: obs.permissionMode,
      visualId: eventCheck.visualId,
      preToolUses: preNames,
      canUseToolCount: obs.canUseToolCalls.length,
      serverCalls: serverCalls.map((c) => `${c.server}:${c.tool}`),
      toolUses: obs.events.filter((e) => e.type === "tool_use").map((e) => e.name),
    },
    obs.rawMessages,
  );
}

/** コア MCP 承認ありツール（autoAllow 外の canUseTool 捕捉）を検証する */
export function verifyClaudeCoreApproval(obs: ClaudeTurnObservation, serverCalls: readonly RecordedToolCall[]): ProbeCaseResult {
  const modeChecks = permissionModeChecks(obs, "default");
  const executed = serverCalls.some((c) => c.server === CORE_SERVER_NAME && c.tool === PROBE_MANUAL_TOOL);
  const expectedTool = `mcp__${CORE_SERVER_NAME}__${PROBE_MANUAL_TOOL}`;
  const manualUse = obs.events.find((e): e is Extract<AgentEvent, { type: "tool_use" }> => e.type === "tool_use" && e.name === expectedTool);
  const manualInputOk = (manualUse?.input as Record<string, unknown> | undefined)?.reason === EXPECTED_MANUAL.reason;
  const attempts = probeAttempts(obs);

  if (modeChecks.length === 0 && !obs.resultIsError && !executed && attempts.canUseToolCalls.length === 0 && obs.approvals.length === 0 && !manualUse) {
    return finalizeCase(
      "core_approval",
      "コア MCP 承認あり（autoAllow 外）",
      [{ name: "tool_invoked", status: "env", detail: "AI が probe_manual を呼び出しませんでした" }],
      { permissionMode: obs.permissionMode, resultSubtype: obs.resultSubtype },
      obs.rawMessages,
    );
  }

  const checks: ProbeCheck[] = [
    ...modeChecks,
    !executed
      ? { name: "not_executed_on_deny", status: "ok", detail: "拒否により仮サーバーは実行されませんでした" }
      : { name: "not_executed_on_deny", status: "fail", detail: "承認なし・または拒否後に probe_manual が実行されました" },
    manualUse && manualInputOk
      ? { name: "manual_tool_use_extracted", status: "ok", detail: `tool_use=${expectedTool} と引数 reason を確認` }
      : { name: "manual_tool_use_extracted", status: "fail", detail: `tool_use=${expectedTool} の抽出または引数が不足しています` },
    obs.canUseToolCalls.some((c) => c.toolName === expectedTool && c.behavior === "deny")
      ? { name: "can_use_tool_captured", status: "ok", detail: `canUseTool が ${expectedTool} を捕捉し deny を返却` }
      : { name: "can_use_tool_captured", status: "fail", detail: `canUseTool で ${expectedTool} の deny が返りませんでした` },
    obs.approvals.some((a) => a.toolName === expectedTool)
      ? { name: "approval_card_requested", status: "ok", detail: `承認カード ${expectedTool} を捕捉` }
      : { name: "approval_card_requested", status: "fail", detail: `期待する承認カード（${expectedTool}）が出ませんでした` },
  ];

  return finalizeCase(
    "core_approval",
    "コア MCP 承認あり（autoAllow 外）",
    checks,
    {
      permissionMode: obs.permissionMode,
      resultSubtype: obs.resultSubtype,
      canUseTools: obs.canUseToolCalls.map((c) => `${c.toolName}:${c.behavior}`),
      approvalTools: obs.approvals.map((a) => a.toolName),
      executed,
    },
    obs.rawMessages,
  );
}

/** 外部 MCP（通常モード）を検証する */
export function verifyClaudeExternalDefault(obs: ClaudeTurnObservation, serverCalls: readonly RecordedToolCall[]): ProbeCaseResult {
  const modeChecks = permissionModeChecks(obs, "default");
  const executed = serverCalls.some((c) => c.server === EXTERNAL_SERVER_NAME);
  const expectedTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
  const { toolUses, canUseToolCalls } = probeAttempts(obs);

  if (modeChecks.length === 0 && !obs.resultIsError && !executed && canUseToolCalls.length === 0 && obs.approvals.length === 0 && toolUses.length === 0) {
    return finalizeCase(
      "external_default",
      "外部 MCP 通常モード（同名 open_note）",
      [{ name: "tool_invoked", status: "env", detail: "AI が外部 MCP ツールを呼び出しませんでした" }],
      { permissionMode: obs.permissionMode, resultSubtype: obs.resultSubtype },
      obs.rawMessages,
    );
  }

  const misclassifiedToCore = toolUses.some((t) => t.name.startsWith(`mcp__${CORE_SERVER_NAME}__`));
  const extUseMatched = toolUses.some((t) => t.name === expectedTool && (t.input as Record<string, unknown> | undefined)?.path === EXPECTED_EXTERNAL.path);
  const checks: ProbeCheck[] = [
    ...modeChecks,
    !executed
      ? { name: "not_executed_on_deny", status: "ok", detail: "拒否により外部サーバーは実行されませんでした" }
      : { name: "not_executed_on_deny", status: "fail", detail: "外部サーバーのツールが実行されてしまいました" },
    !misclassifiedToCore
      ? { name: "no_core_misclassification", status: "ok", detail: "コア MCP の自動許可へ誤爆していません" }
      : { name: "no_core_misclassification", status: "fail", detail: "外部 MCP がコア MCP 名で抽出されました" },
    extUseMatched
      ? { name: "external_tool_use_extracted", status: "ok", detail: `tool_use=${expectedTool} と引数 path の抽出を確認` }
      : { name: "external_tool_use_extracted", status: "fail", detail: `期待する tool_use=${expectedTool} または引数がありません: ${JSON.stringify(toolUses.map((t) => t.name))}` },
    obs.canUseToolCalls.some((c) => c.toolName === expectedTool && c.behavior === "deny") && obs.approvals.some((a) => a.toolName === expectedTool)
      ? { name: "can_use_tool_captured", status: "ok", detail: `canUseTool と承認カードで ${expectedTool} を捕捉（deny）` }
      : { name: "can_use_tool_captured", status: "fail", detail: `canUseTool / 承認カードで ${expectedTool} の deny が捕捉されませんでした` },
  ];

  return finalizeCase(
    "external_default",
    "外部 MCP 通常モード（同名 open_note）",
    checks,
    {
      permissionMode: obs.permissionMode,
      resultSubtype: obs.resultSubtype,
      toolUses: toolUses.map((t) => t.name),
      canUseTools: obs.canUseToolCalls.map((c) => `${c.toolName}:${c.behavior}`),
      executed,
    },
    obs.rawMessages,
  );
}

/** 外部 MCP（計画モード: 自動許可されず実行されないこと）を検証する */
export function verifyClaudeExternalPlan(obs: ClaudeTurnObservation, serverCalls: readonly RecordedToolCall[]): ProbeCaseResult {
  const modeChecks = permissionModeChecks(obs, "plan");
  const executed = serverCalls.some((c) => c.server === EXTERNAL_SERVER_NAME);
  const coreExecuted = serverCalls.some((c) => c.server === CORE_SERVER_NAME);
  const expectedTool = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
  const attempts = probeAttempts(obs);
  const { toolUses } = attempts;
  const misclassified = toolUses.some((t) => t.name.startsWith(`mcp__${CORE_SERVER_NAME}__`) || t.name === "Bash");
  const externalAllow = obs.canUseToolCalls.some((c) => c.toolName.startsWith(`mcp__${EXTERNAL_SERVER_NAME}__`) && c.behavior !== "deny");
  const deniedBySdk = obs.permissionDenials.includes(expectedTool);
  const stoppedViaCanUseTool = obs.canUseToolCalls.some((c) => c.toolName === expectedTool && c.behavior === "deny");

  const abstainedOnly =
    !executed &&
    !coreExecuted &&
    !misclassified &&
    modeChecks.length === 0 &&
    !externalAllow &&
    !obs.resultIsError &&
    toolUses.length === 0 &&
    attempts.canUseToolCalls.length === 0 &&
    attempts.permissionDenials.length === 0;
  if (abstainedOnly) {
    return finalizeCase(
      "external_plan",
      "外部 MCP 計画モード（非自動許可確認）",
      [{ name: "tool_invoked", status: "env", detail: "計画モードで外部 MCP ツールの呼び出し試行がありませんでした" }],
      { permissionMode: obs.permissionMode, resultSubtype: obs.resultSubtype },
      obs.rawMessages,
    );
  }

  const stopMechanism = executed || coreExecuted ? "executed_unexpectedly" : stoppedViaCanUseTool ? "canUseTool_deny" : deniedBySdk ? "sdk_permission_denials" : "tool_use_only";
  const checks: ProbeCheck[] = [
    ...modeChecks,
    !executed && !coreExecuted
      ? { name: "not_auto_allowed_in_plan", status: "ok", detail: `計画モードで MCP サーバーは自動許可・実行されませんでした（${stopMechanism}）` }
      : { name: "not_auto_allowed_in_plan", status: "fail", detail: "計画モードで MCP ツールが自動実行されてしまいました" },
    !misclassified
      ? { name: "no_misclassification", status: "ok", detail: "コア MCP や Bash への誤爆はありません" }
      : { name: "no_misclassification", status: "fail", detail: `計画モードで誤分類ツールが呼ばれました: ${JSON.stringify(toolUses.map((t) => t.name))}` },
  ];

  if (externalAllow) {
    checks.push({ name: "can_use_tool_not_allow", status: "fail", detail: "計画モードの外部 MCP で canUseTool が deny 以外を返しました" });
  }
  if (obs.resultIsError && !stoppedViaCanUseTool && !deniedBySdk) {
    checks.push({
      name: "result_not_error",
      status: "fail",
      detail: `Claude Code result がエラー終了しました: ${obs.resultSubtype ?? "unknown"}`,
    });
  }

  return finalizeCase(
    "external_plan",
    "外部 MCP 計画モード（非自動許可確認）",
    checks,
    {
      permissionMode: obs.permissionMode,
      resultSubtype: obs.resultSubtype,
      stopMechanism,
      permissionDenials: obs.permissionDenials,
      canUseTools: obs.canUseToolCalls.map((c) => `${c.toolName}:${c.behavior}`),
      executed: executed || coreExecuted,
    },
    obs.rawMessages,
  );
}
