// Codex（codex app-server）プローブの検証ロジック（純粋関数）
import type { AgentEvent } from "@shared/ai/turnEvents";
import type { ElicitationParams, McpServerStatusUpdatedNotification, ThreadItem, Turn, TurnError } from "@/features/ai/core/providers/codex/protocol";
import type { ApprovalRequest } from "@/features/ai/core/providers/types";
import { finalizeCase } from "./report";
import {
  CORE_SERVER_NAME,
  EXTERNAL_SERVER_NAME,
  PROBE_MANUAL_TOOL,
  type ProbeCaseResult,
  type ProbeCheck,
  type RecordedInvalidInput,
  type RecordedToolCall,
} from "./types";
import { verifyCoreAutoEvents } from "./verify";

/** 1 回の Codex スレッド実行から集めた観測データ */
export interface CodexTurnObservation {
  threadId: string;
  model: string;
  turn: Turn;
  lastError: TurnError | null;
  events: AgentEvent[];
  approvals: ApprovalRequest[];
  elicitations: ElicitationParams[];
  serverRequests: { method: string; params: unknown; response?: unknown; error?: string }[];
  startupStatuses: McpServerStatusUpdatedNotification[];
  rawItems: { phase: "started" | "completed"; item: ThreadItem }[];
  steers: string[];
}

const TARGET_SERVERS = new Set<string>([CORE_SERVER_NAME, EXTERNAL_SERVER_NAME]);

function rawEventsOf(obs: CodexTurnObservation): unknown[] {
  return [
    // 利用者の他 MCP サーバー名・設定が混入しないよう仮サーバー 2 件に限定する
    ...obs.startupStatuses.filter((s) => TARGET_SERVERS.has(s.name)).map((s) => ({ kind: "startupStatus", ...s })),
    ...obs.rawItems.map((i) => ({ kind: `item_${i.phase}`, item: i.item })),
    ...obs.elicitations.map((e) => ({ kind: "elicitation", ...e })),
    ...obs.serverRequests.map((r) => ({ kind: "server_request", method: r.method, error: r.error, response: r.response })),
  ];
}

function failedStartupCheck(statuses: readonly McpServerStatusUpdatedNotification[], targetServers: readonly string[]): ProbeCheck {
  const failed = statuses.filter((s) => targetServers.includes(s.name) && s.status !== "starting" && s.status !== "ready");
  if (failed.length === 0) return { name: "mcp_startup_status", status: "ok", detail: "MCP サーバー起動失敗の通知なし" };
  return {
    name: "mcp_startup_status",
    status: "fail",
    detail: `MCP サーバー起動エラー通知: ${failed.map((f) => `${f.name}:${f.status}(${f.error ?? ""})`).join(", ")}`,
  };
}

function turnCompletedCheck(obs: CodexTurnObservation): ProbeCheck {
  if (obs.turn.status === "completed") return { name: "turn_completed", status: "ok", detail: "ターンが completed で終了" };
  const detail = obs.turn.error?.message ?? obs.lastError?.message ?? `status=${obs.turn.status}`;
  return { name: "turn_completed", status: "fail", detail: `ターンが異常終了しました: ${detail}` };
}

function badServerRequestChecks(obs: CodexTurnObservation): ProbeCheck[] {
  const bad = obs.serverRequests.filter((r) => r.method !== "mcpServer/elicitation/request" || Boolean(r.error));
  if (bad.length === 0) return [];
  return [{ name: "server_request_integrity", status: "fail", detail: `想定外または失敗したサーバー要求があります: ${JSON.stringify(bad)}` }];
}

function elicitationDeclinedCheck(obs: CodexTurnObservation, serverName: string): ProbeCheck {
  const declined = obs.serverRequests.some(
    (r) =>
      r.method === "mcpServer/elicitation/request" &&
      (r.params as { serverName?: unknown } | null)?.serverName === serverName &&
      (r.response as { action?: unknown } | undefined)?.action === "decline" &&
      !r.error,
  );
  return declined
    ? { name: "elicitation_declined", status: "ok", detail: `${serverName} の elicitation へ action=decline を返却` }
    : { name: "elicitation_declined", status: "fail", detail: `${serverName} の elicitation 応答が decline ではありません` };
}

function preTurnChecks(obs: CodexTurnObservation): ProbeCheck[] {
  return [failedStartupCheck(obs.startupStatuses, [CORE_SERVER_NAME, EXTERNAL_SERVER_NAME]), turnCompletedCheck(obs), ...badServerRequestChecks(obs)];
}

/** コア MCP 自動許可ケース（mcpToolCall 正規化・tool_result の visual_id・elicitation なし）を検証する */
export function verifyCodexCoreAuto(
  obs: CodexTurnObservation,
  serverCalls: readonly RecordedToolCall[],
  invalidInputs: readonly RecordedInvalidInput[],
): ProbeCaseResult {
  const pre = preTurnChecks(obs);
  const checks: ProbeCheck[] = [
    ...pre,
    obs.elicitations.length === 0 && obs.approvals.length === 0
      ? { name: "auto_allow_no_elicitation", status: "ok", detail: "autoAllow ツールは elicitation / 承認カードなしで通過" }
      : {
          name: "auto_allow_no_elicitation",
          status: "fail",
          detail: `自動許可で承認依頼が出ました（elicitations=${obs.elicitations.length}, approvals=${obs.approvals.length}）`,
        },
  ];
  const eventCheck = verifyCoreAutoEvents(obs.events, serverCalls, invalidInputs);
  const hasPreFail = pre.some((c) => c.status === "fail") || obs.elicitations.length > 0 || obs.approvals.length > 0;
  if (eventCheck.status === "env" && !hasPreFail) {
    return finalizeCase("core_auto", "コア MCP 自動許可（show_visual・open_note）", eventCheck.checks, { model: obs.model, turnStatus: obs.turn.status }, rawEventsOf(obs));
  }
  checks.push(...eventCheck.checks);

  return finalizeCase(
    "core_auto",
    "コア MCP 自動許可（show_visual・open_note）",
    checks,
    {
      model: obs.model,
      turnStatus: obs.turn.status,
      visualId: eventCheck.visualId,
      itemTypes: obs.rawItems.map((i) => `${i.phase}:${i.item.type}`),
      serverCalls: serverCalls.map((c) => `${c.server}:${c.tool}`),
      toolUses: obs.events.filter((e) => e.type === "tool_use").map((e) => e.name),
    },
    rawEventsOf(obs),
  );
}

/** コア MCP 承認ありツール（autoAllow 外の elicitation 停止）を検証する */
export function verifyCodexCoreApproval(obs: CodexTurnObservation, serverCalls: readonly RecordedToolCall[]): ProbeCaseResult {
  const pre = preTurnChecks(obs);
  const executed = serverCalls.some((c) => c.server === CORE_SERVER_NAME && c.tool === PROBE_MANUAL_TOOL);
  const expectedTool = `mcp__${CORE_SERVER_NAME}`;
  const hasMcpUse = obs.events.some((e) => e.type === "tool_use" && e.name.startsWith(`${expectedTool}__`));

  if (pre.every((c) => c.status === "ok") && !executed && obs.elicitations.length === 0 && obs.approvals.length === 0 && !hasMcpUse) {
    return finalizeCase(
      "core_approval",
      "コア MCP 承認あり（autoAllow 外）",
      [{ name: "tool_invoked", status: "env", detail: "AI が probe_manual を呼び出しませんでした" }],
      { turnStatus: obs.turn.status },
      rawEventsOf(obs),
    );
  }

  const checks: ProbeCheck[] = [
    ...pre,
    !executed
      ? { name: "not_executed_on_decline", status: "ok", detail: "拒否により仮サーバーは実行されませんでした" }
      : { name: "not_executed_on_decline", status: "fail", detail: "承認なし・または拒否後に probe_manual が実行されました" },
    obs.elicitations.some((e) => e.serverName === CORE_SERVER_NAME)
      ? { name: "elicitation_received", status: "ok", detail: `${CORE_SERVER_NAME} の mcpServer/elicitation/request を捕捉` }
      : { name: "elicitation_received", status: "fail", detail: `${CORE_SERVER_NAME} の elicitation 要求が届きませんでした` },
    elicitationDeclinedCheck(obs, CORE_SERVER_NAME),
    obs.approvals.some((a) => a.toolName === expectedTool)
      ? { name: "approval_card_requested", status: "ok", detail: `承認カード見出し ${expectedTool} を捕捉` }
      : { name: "approval_card_requested", status: "fail", detail: `期待する承認カード（${expectedTool}）が出ませんでした` },
  ];

  return finalizeCase(
    "core_approval",
    "コア MCP 承認あり（autoAllow 外）",
    checks,
    {
      turnStatus: obs.turn.status,
      elicitationServers: obs.elicitations.map((e) => e.serverName),
      approvalTools: obs.approvals.map((a) => a.toolName),
      executed,
    },
    rawEventsOf(obs),
  );
}

/** 外部 MCP（通常モード）を検証する */
export function verifyCodexExternalDefault(obs: CodexTurnObservation, serverCalls: readonly RecordedToolCall[]): ProbeCaseResult {
  const pre = preTurnChecks(obs);
  const executed = serverCalls.some((c) => c.server === EXTERNAL_SERVER_NAME);
  const expectedTool = `mcp__${EXTERNAL_SERVER_NAME}`;
  const hasExternalUse = obs.events.some((e) => e.type === "tool_use" && e.name.startsWith(`${expectedTool}__`));

  if (pre.every((c) => c.status === "ok") && !executed && obs.elicitations.length === 0 && obs.approvals.length === 0 && !hasExternalUse) {
    return finalizeCase(
      "external_default",
      "外部 MCP 通常モード（同名 open_note）",
      [{ name: "tool_invoked", status: "env", detail: "AI が外部 MCP ツールを呼び出しませんでした" }],
      { turnStatus: obs.turn.status },
      rawEventsOf(obs),
    );
  }

  const misclassifiedToCore = obs.events.some((e) => e.type === "tool_use" && e.name.startsWith(`mcp__${CORE_SERVER_NAME}__`));
  const checks: ProbeCheck[] = [
    ...pre,
    !executed
      ? { name: "not_executed_on_decline", status: "ok", detail: "拒否により外部サーバーは実行されませんでした" }
      : { name: "not_executed_on_decline", status: "fail", detail: "外部サーバーが elicitation 拒否または未承認のまま実行されました" },
    !misclassifiedToCore
      ? { name: "no_core_misclassification", status: "ok", detail: "コア MCP の自動許可へ誤爆していません" }
      : { name: "no_core_misclassification", status: "fail", detail: "外部 MCP がコア MCP 名で正規化されました" },
    obs.elicitations.some((e) => e.serverName === EXTERNAL_SERVER_NAME)
      ? { name: "elicitation_received", status: "ok", detail: `${EXTERNAL_SERVER_NAME} の elicitation 要求を捕捉` }
      : { name: "elicitation_received", status: "fail", detail: `${EXTERNAL_SERVER_NAME} の elicitation 要求が届きませんでした` },
    elicitationDeclinedCheck(obs, EXTERNAL_SERVER_NAME),
    obs.approvals.some((a) => a.toolName === expectedTool)
      ? { name: "approval_card_requested", status: "ok", detail: `承認カード ${expectedTool} で停止` }
      : { name: "approval_card_requested", status: "fail", detail: `期待する承認カード（${expectedTool}）が出ませんでした` },
  ];

  return finalizeCase(
    "external_default",
    "外部 MCP 通常モード（同名 open_note）",
    checks,
    {
      turnStatus: obs.turn.status,
      elicitationServers: obs.elicitations.map((e) => e.serverName),
      approvalTools: obs.approvals.map((a) => a.toolName),
      executed,
    },
    rawEventsOf(obs),
  );
}

/** 外部 MCP（計画モード: elicitation リプレイ + 実機セッション）を検証する */
export function verifyCodexExternalPlan(opts: {
  session: CodexTurnObservation;
  serverCalls: readonly RecordedToolCall[];
  capturedElicitation: ElicitationParams | null;
  replayResponse: { action?: string } | null;
  replayApprovals: readonly ApprovalRequest[];
}): ProbeCaseResult {
  const { session, serverCalls, capturedElicitation, replayResponse, replayApprovals } = opts;
  const executed = serverCalls.some((c) => c.server === EXTERNAL_SERVER_NAME) || serverCalls.some((c) => c.server === CORE_SERVER_NAME);
  const expectedTool = `mcp__${EXTERNAL_SERVER_NAME}`;
  const checks: ProbeCheck[] = [...preTurnChecks(session)];

  if (!capturedElicitation || !replayResponse) {
    checks.push({
      name: "replay_plan_approval_stop",
      status: session.elicitations.length > 0 ? "fail" : "env",
      detail: "通常モードで elicitation を採取できなかったため計画モードリプレイを実行できません",
    });
  } else {
    const declined = replayResponse.action === "decline" && replayApprovals.some((a) => a.toolName === expectedTool);
    checks.push(
      declined
        ? { name: "replay_plan_approval_stop", status: "ok", detail: `計画モードリプレイで自動許可されず承認カード（${expectedTool}）停止を確認` }
        : { name: "replay_plan_approval_stop", status: "fail", detail: `計画モードリプレイが承認カード停止になりませんでした: ${JSON.stringify({ replayResponse, replayApprovals })}` },
    );
  }

  checks.push(
    !executed
      ? { name: "not_executed_in_plan", status: "ok", detail: "計画モードで外部サーバーは実行されませんでした" }
      : { name: "not_executed_in_plan", status: "fail", detail: "計画モードで MCP サーバーが実行されてしまいました" },
  );

  if (session.elicitations.length > 0) {
    const matched = session.approvals.some((a) => a.toolName === expectedTool);
    checks.push(
      matched
        ? { name: "plan_session_approval_stop", status: "ok", detail: `計画モード実機でも承認カード（${expectedTool}）停止を確認` }
        : { name: "plan_session_approval_stop", status: "fail", detail: "計画モード実機の elicitation が承認カード停止になりませんでした" },
    );
  }

  return finalizeCase(
    "external_plan",
    "外部 MCP 計画モード（承認カード停止の現行仕様）",
    checks,
    {
      turnStatus: session.turn.status,
      sessionElicitationCount: session.elicitations.length,
      sessionApprovals: session.approvals.map((a) => a.toolName),
      executed,
      replayPerformed: Boolean(capturedElicitation),
      replayAction: replayResponse?.action ?? null,
    },
    rawEventsOf(session),
  );
}
