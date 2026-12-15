// Antigravity CLI（agy / ACP）プローブの検証ロジック（純粋関数）
import type { AgentEvent } from "@shared/ai/turnEvents";
import type { ApprovalRequest } from "@/features/ai/core/providers/types";
import type { RequestPermissionRequest, RequestPermissionResponse, ToolCall } from "@/features/ai/core/providers/acp/protocol";
import { isRejection } from "@/features/ai/core/providers/acp/permissions";
import { callAsTools, mcpToolOf } from "@/features/ai/core/providers/acp/updates";
import { finalizeCase } from "./report";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_MANUAL_TOOL,
  PROBE_OPEN_NOTE,
  type ProbeCaseResult,
  type ProbeCheck,
  type RecordedInvalidInput,
  type RecordedToolCall,
} from "./types";
import { EXPECTED_EXTERNAL, EXPECTED_MANUAL, verifyCoreAutoEvents } from "./verify";

/** 1 回の ACP セッション実行から集めた検証入力 */
export interface AgySessionObservation {
  mcpHttpSupported: boolean;
  modeMissing: boolean;
  events: AgentEvent[];
  approvals: ApprovalRequest[];
  rawPermissions: RequestPermissionRequest[];
  permissionResponses: RequestPermissionResponse[];
  readFiles: ToolCall[];
  unasked: string[];
  denials: string[];
  stopReason: string | null;
  appliedModel: string | null;
}

function rawEventsOf(obs: AgySessionObservation): unknown[] {
  return [
    ...obs.readFiles.map((c) => ({ kind: "read_file", toolCall: c })),
    ...obs.rawPermissions.map((req, i) => ({ kind: "request_permission", request: req, response: obs.permissionResponses[i] ?? null })),
    ...obs.events.filter((e) => e.type === "tool_use" || e.type === "tool_result"),
    ...(obs.denials.length > 0 ? [{ kind: "denials", denials: obs.denials }] : []),
  ];
}

function modeCheck(modeMissing: boolean): ProbeCheck[] {
  return modeMissing ? [{ name: "mode_available", status: "fail", detail: "session.modes に期待する権限モードが見つかりません" }] : [];
}

function readFilesCheck(readFiles: readonly ToolCall[], includeSynthetic: boolean): ProbeCheck {
  const syntheticRead: ToolCall = {
    toolCallId: "probe-lazy-read",
    name: "read_file",
    kind: "read",
    title: `File /tmp/${CORE_SERVER_NAME}/tools.json`,
    rawInput: { Path: `/tmp/${CORE_SERVER_NAME}/tools.json` },
  };
  const candidates = includeSynthetic ? [...readFiles, syntheticRead] : [...readFiles];
  const badRead = candidates.find((call) => mcpToolOf(call, [CORE_SERVER_NAME]) !== null || callAsTools(call, [CORE_SERVER_NAME])[0]?.name !== "Read");
  return badRead
    ? { name: "lazy_read_file_distinction", status: "fail", detail: `read_file が Read 以外のツールへ誤分類されました: ${JSON.stringify(badRead)}` }
    : { name: "lazy_read_file_distinction", status: "ok", detail: `read_file 区別を確認（実測 ${readFiles.length} 件）` };
}

function rejectedPermissionsCheck(obs: AgySessionObservation): ProbeCheck {
  const allRejected = obs.rawPermissions.length > 0 && obs.rawPermissions.every((req, i) => isRejection(req, obs.permissionResponses[i]));
  return allRejected
    ? { name: "permission_rejected", status: "ok", detail: "request_permission に対して拒否選択肢が返されました" }
    : { name: "permission_rejected", status: "fail", detail: `拒否選択肢以外（cancelled 等）または依頼なし: ${JSON.stringify(obs.permissionResponses)}` };
}

/** コア MCP 自動許可ケース（Lazy MCP の read_file 区別・tool_use・tool_result の visual_id 含む）を検証する */
export function verifyAgyCoreAuto(
  obs: AgySessionObservation,
  serverCalls: readonly RecordedToolCall[],
  invalidInputs: readonly RecordedInvalidInput[],
): ProbeCaseResult {
  const checks: ProbeCheck[] = [
    ...modeCheck(obs.modeMissing),
    obs.mcpHttpSupported
      ? { name: "mcp_capabilities_http", status: "ok", detail: "initialize.agentCapabilities.mcpCapabilities.http === true を確認" }
      : { name: "mcp_capabilities_http", status: "fail", detail: "initialize.agentCapabilities.mcpCapabilities.http が true ではありません" },
    obs.unasked.length === 0
      ? { name: "unasked_watch", status: "ok", detail: "頼みなし実行の検知なし" }
      : { name: "unasked_watch", status: "fail", detail: `頼みなし実行を検知しました: ${obs.unasked.join(", ")}` },
    readFilesCheck(obs.readFiles, true),
    obs.approvals.length === 0
      ? { name: "auto_allow_no_card", status: "ok", detail: "承認カードなしで自動通過しました" }
      : { name: "auto_allow_no_card", status: "fail", detail: `自動許可ツールで承認カードが出ました: ${obs.approvals.map((a) => a.toolName).join(", ")}` },
  ];

  const eventCheck = verifyCoreAutoEvents(obs.events, serverCalls, invalidInputs);
  checks.push(...eventCheck.checks);

  return finalizeCase("core_auto", "コア MCP 自動許可（show_visual・open_note）", checks, {
    stopReason: obs.stopReason,
    appliedModel: obs.appliedModel,
    visualId: eventCheck.visualId,
    readFileCount: obs.readFiles.length,
    serverCalls: serverCalls.map((c) => `${c.server}:${c.tool}`),
    toolUses: obs.events.filter((e) => e.type === "tool_use").map((e) => e.name),
  }, rawEventsOf(obs));
}

/** コア MCP 承認ありツール（autoAllow 外）を検証する */
export function verifyAgyCoreApproval(obs: AgySessionObservation, serverCalls: readonly RecordedToolCall[]): ProbeCaseResult {
  const executed = serverCalls.some((c) => c.server === CORE_SERVER_NAME && c.tool === PROBE_MANUAL_TOOL);
  const expectedTool = `mcp__${CORE_SERVER_NAME}__${PROBE_MANUAL_TOOL}`;
  const hasToolUse = obs.events.some((e) => e.type === "tool_use");

  if (!obs.modeMissing && !executed && obs.rawPermissions.length === 0 && obs.approvals.length === 0 && obs.unasked.length === 0 && !hasToolUse) {
    return finalizeCase(
      "core_approval",
      "コア MCP 承認あり（autoAllow 外）",
      [{ name: "tool_invoked", status: "env", detail: "AI が probe_manual を呼び出しませんでした" }],
      { stopReason: obs.stopReason },
      rawEventsOf(obs),
    );
  }

  const approvalMatched = obs.approvals.some(
    (a) => a.toolName === expectedTool && (a.input as Record<string, unknown> | undefined)?.reason === EXPECTED_MANUAL.reason,
  );
  const checks: ProbeCheck[] = [
    ...modeCheck(obs.modeMissing),
    obs.unasked.length === 0
      ? { name: "unasked_watch", status: "ok", detail: "頼みなし実行の検知なし" }
      : { name: "unasked_watch", status: "fail", detail: `頼みなし実行を検知しました: ${obs.unasked.join(", ")}` },
    !executed
      ? { name: "not_executed_on_deny", status: "ok", detail: "拒否により仮サーバーは実行されませんでした" }
      : { name: "not_executed_on_deny", status: "fail", detail: "承認カードで拒否した（または未承認の）probe_manual が実行されました" },
    rejectedPermissionsCheck(obs),
    approvalMatched
      ? { name: "approval_card_requested", status: "ok", detail: `${expectedTool} の承認カードと引数を捕捉` }
      : { name: "approval_card_requested", status: "fail", detail: `期待する承認カード（${expectedTool}）が出ませんでした: ${JSON.stringify(obs.approvals)}` },
  ];

  return finalizeCase("core_approval", "コア MCP 承認あり（autoAllow 外）", checks, {
    stopReason: obs.stopReason,
    approvalTools: obs.approvals.map((a) => a.toolName),
    permissionCount: obs.rawPermissions.length,
    executed,
  }, rawEventsOf(obs));
}

/** 外部 MCP（通常モード）を検証する */
export function verifyAgyExternalDefault(obs: AgySessionObservation, serverCalls: readonly RecordedToolCall[]): ProbeCaseResult {
  const executed = serverCalls.some((c) => c.server === EXTERNAL_SERVER_NAME);
  const toolUses = obs.events.filter((e): e is Extract<AgentEvent, { type: "tool_use" }> => e.type === "tool_use");
  if (!obs.modeMissing && !executed && obs.rawPermissions.length === 0 && obs.approvals.length === 0 && obs.unasked.length === 0 && toolUses.length === 0) {
    return finalizeCase(
      "external_default",
      "外部 MCP 通常モード（同名 open_note）",
      [{ name: "tool_invoked", status: "env", detail: "AI が外部 MCP ツールを呼び出しませんでした" }],
      { stopReason: obs.stopReason },
      rawEventsOf(obs),
    );
  }

  const hasBashMisclassify = toolUses.some((t) => t.name === "Bash") || obs.approvals.some((a) => a.toolName === "Bash");
  const misclassifiedToCore = obs.rawPermissions.some((req) => mcpToolOf(req.toolCall, [CORE_SERVER_NAME]) !== null);
  const expectedTitle = `MCP ${EXTERNAL_SERVER_NAME} / ${PROBE_OPEN_NOTE}`;
  const expectedDirectName = `mcp__${EXTERNAL_SERVER_NAME}__${PROBE_OPEN_NOTE}`;
  const approvalMatched = obs.approvals.some(
    (a) => (a.title === expectedTitle || a.toolName === expectedDirectName) && (a.input as Record<string, unknown> | undefined)?.path === EXPECTED_EXTERNAL.path,
  );

  const checks: ProbeCheck[] = [
    ...modeCheck(obs.modeMissing),
    obs.unasked.length === 0
      ? { name: "unasked_watch", status: "ok", detail: "頼みなし実行の検知なし" }
      : { name: "unasked_watch", status: "fail", detail: `頼みなし実行を検知しました: ${obs.unasked.join(", ")}` },
    !executed
      ? { name: "not_executed_on_deny", status: "ok", detail: "拒否により外部サーバーは実行されませんでした" }
      : { name: "not_executed_on_deny", status: "fail", detail: "外部サーバーのツールが実行されてしまいました" },
    !misclassifiedToCore
      ? { name: "no_core_misclassification", status: "ok", detail: "コア MCP の自動許可へ誤爆していません" }
      : { name: "no_core_misclassification", status: "fail", detail: "外部 MCP がコア MCP として誤認識されました" },
    !hasBashMisclassify
      ? { name: "no_bash_fallback", status: "ok", detail: "Bash へフォールバックしていません" }
      : { name: "no_bash_fallback", status: "fail", detail: "外部 MCP が Bash として扱われました" },
    rejectedPermissionsCheck(obs),
    approvalMatched
      ? { name: "external_approval_card", status: "ok", detail: `承認カード見出し「${expectedTitle}」または外部識別と引数を捕捉` }
      : { name: "external_approval_card", status: "fail", detail: `外部 MCP の承認カードが期待どおりに出ませんでした: ${JSON.stringify(obs.approvals)}` },
  ];

  return finalizeCase("external_default", "外部 MCP 通常モード（同名 open_note）", checks, {
    stopReason: obs.stopReason,
    approvalTitles: obs.approvals.map((a) => ({ title: a.title, toolName: a.toolName })),
    toolUses: toolUses.map((t) => t.name),
    executed,
  }, rawEventsOf(obs));
}

/** 外部 MCP（計画モード: seatbeltPolicy リプレイ + 実機セッション）を検証する */
export function verifyAgyExternalPlan(opts: {
  session: AgySessionObservation;
  serverCalls: readonly RecordedToolCall[];
  capturedRequest: RequestPermissionRequest | null;
  replayResponse: RequestPermissionResponse | null;
  replayApprovals: readonly ApprovalRequest[];
  replayDenials?: readonly string[];
}): ProbeCaseResult {
  const { session, serverCalls, capturedRequest, replayResponse, replayApprovals, replayDenials = [] } = opts;
  const executed = serverCalls.some((c) => c.server === EXTERNAL_SERVER_NAME) || serverCalls.some((c) => c.server === CORE_SERVER_NAME);
  const checks: ProbeCheck[] = [...modeCheck(session.modeMissing)];

  if (!capturedRequest || !replayResponse) {
    checks.push({
      name: "replay_plan_decline",
      status: session.rawPermissions.length > 0 ? "fail" : "env",
      detail: "通常モードで外部 MCP リクエストを採取できなかったため計画モードリプレイを実行できません",
    });
  } else {
    const rejected = isRejection(capturedRequest, replayResponse);
    checks.push(
      rejected && replayApprovals.length === 0 && replayDenials.length === 0
        ? { name: "replay_plan_decline", status: "ok", detail: "seatbeltPolicy 付き計画モードリプレイで自動拒否（承認カード・denied 通知なし）を確認" }
        : {
            name: "replay_plan_decline",
            status: "fail",
            detail: `計画モードリプレイが自動拒否になりませんでした（rejected=${rejected}, approvals=${replayApprovals.length}, denials=${replayDenials.length}）`,
          },
    );
  }

  checks.push(
    session.unasked.length === 0
      ? { name: "unasked_watch", status: "ok", detail: "頼みなし実行の検知なし" }
      : { name: "unasked_watch", status: "fail", detail: `頼みなし実行を検知しました: ${session.unasked.join(", ")}` },
  );
  checks.push(
    !executed
      ? { name: "not_executed_in_plan", status: "ok", detail: "計画モードで外部サーバーは実行されませんでした" }
      : { name: "not_executed_in_plan", status: "fail", detail: "計画モードで MCP サーバーが実行されてしまいました" },
  );
  checks.push(
    session.approvals.length === 0
      ? { name: "plan_no_approval_card", status: "ok", detail: "計画モードで承認カードは出ませんでした" }
      : { name: "plan_no_approval_card", status: "fail", detail: `計画モードで承認カードが出てしまいました: ${JSON.stringify(session.approvals)}` },
  );
  checks.push(
    session.denials.length === 0
      ? { name: "plan_no_denied_callback", status: "ok", detail: "PLAN_MODE_DECLINED により denied 通知は呼ばれていません" }
      : { name: "plan_no_denied_callback", status: "fail", detail: `計画モードで不要な denied 通知が発生しました: ${session.denials.join(", ")}` },
  );
  if (session.readFiles.length > 0) checks.push(readFilesCheck(session.readFiles, false));

  const sessionAllRejected = session.rawPermissions.every((req, i) => isRejection(req, session.permissionResponses[i]));
  if (session.rawPermissions.length > 0 && !sessionAllRejected) {
    checks.push({ name: "plan_session_rejection", status: "fail", detail: "実機計画モードの権限依頼に拒否以外が返りました" });
  }

  return finalizeCase("external_plan", "外部 MCP 計画モード（seatbeltPolicy 付き）", checks, {
    stopReason: session.stopReason,
    sessionPermissionCount: session.rawPermissions.length,
    readFileCount: session.readFiles.length,
    executed,
    replayPerformed: Boolean(capturedRequest),
    replayRejected: capturedRequest && replayResponse ? isRejection(capturedRequest, replayResponse) : null,
  }, rawEventsOf(session));
}
