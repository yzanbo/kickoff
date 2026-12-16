import path from "node:path";
import { toolUse } from "@shared/ai/claudeTools";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import type { AcpSubagentCall, AcpSubagentToolState } from "@/features/ai/core/providers/acp/delegation";
import { clipToolResult } from "@/features/ai/core/providers/shared/events";
import { parseAgyTranscriptModel, parseCreatedSubagentOutput, readChildStepCallIds, resolveTranscriptPath } from "./subagentRecords";
import { classifyGenericResult, convertAgySubagentTool } from "./subagentTools";
import { createTranscriptCursor, readTranscriptDelta, stepTokensOf, type AgyTranscriptStep, type TranscriptCursor } from "./subagentTranscript";

/** 入れ子（孫以降）の再帰追跡の深さ上限 */
const MAX_NESTED_DEPTH = 4;

export interface PendingHandback {
  message: string;
  truncated: boolean;
  deferredEmit: boolean;
}

export interface TrackedSubagent {
  toolCallId: string;
  parentToolCallId: string | null;
  parentConvId: string;
  depth: number;
  description: string;
  subagentType: string | null;
  conversationId: string | null;
  logPath: string | null;
  emittedLink: boolean;
  emittedModel: string | null;
  emittedEffort: string | null;
  closed: boolean;
  cursor: TranscriptCursor;
  dbCursor: number;
  processedSteps: Set<number>;
  plannerCallIds: Map<number, string[]>;
  stepCallIds: Map<number, string>;
  stepToToolId: Map<number, string>;
  pendingHandbacks: Map<string, PendingHandback>;
  pendingNestedLaunches: Map<string, AcpSubagentCall>;
  dbReportMessage: string | null;
  toolUses: number;
  tokens: number | undefined;
  lastTool: string | undefined;
  lastProgressSig: string | null;
}

export function makeTracked(fields: {
  toolCallId: string;
  parentToolCallId: string | null;
  parentConvId: string;
  depth: number;
  description: string;
  subagentType: string | null;
  conversationId: string | null;
  logPath: string | null;
}): TrackedSubagent {
  return {
    ...fields,
    emittedLink: false,
    emittedModel: null,
    emittedEffort: null,
    closed: false,
    cursor: createTranscriptCursor(),
    dbCursor: -1,
    processedSteps: new Set(),
    plannerCallIds: new Map(),
    stepCallIds: new Map(),
    stepToToolId: new Map(),
    pendingHandbacks: new Map(),
    pendingNestedLaunches: new Map(),
    dbReportMessage: null,
    toolUses: 0,
    tokens: undefined,
    lastTool: undefined,
    lastProgressSig: null,
  };
}

export interface SyncChildDeps {
  agyDir: string;
  mcpServers: readonly string[];
  toolState: AcpSubagentToolState;
  cb: Pick<ProviderCallbacks, "emit" | "subagentProgress">;
  onNestedChild: (child: TrackedSubagent) => void;
}

function emitSubagentEvent(
  cb: Pick<ProviderCallbacks, "emit">,
  item: TrackedSubagent,
  status: "running" | "completed",
  extra: { model?: string; summary?: string } = {},
): void {
  if (!item.conversationId) return;
  cb.emit({
    type: "subagent",
    task_id: item.conversationId,
    tool_use_id: item.toolCallId,
    description: item.description,
    ...(item.subagentType ? { subagent_type: item.subagentType } : {}),
    ...(extra.model ? { model: extra.model } : item.emittedModel ? { model: item.emittedModel } : {}),
    status,
    ...(status === "completed" && item.toolUses > 0 ? { tool_uses: item.toolUses } : {}),
    ...(status === "completed" && item.tokens !== undefined ? { tokens: item.tokens } : {}),
    ...(extra.summary ? { summary: extra.summary } : {}),
  });
}

/** 追跡中のサブエージェントを完了状態にし、subagent(completed) と親と同じ parent 付きの tool_result を対で出す */
export function completeSubagent(cb: Pick<ProviderCallbacks, "emit">, item: TrackedSubagent, report: string): void {
  if (item.closed || !item.conversationId) return;
  item.closed = true;
  item.emittedLink = true;
  emitSubagentEvent(cb, item, "completed", report ? { summary: report } : {});
  cb.emit({
    type: "tool_result",
    tool_use_id: item.toolCallId,
    content: clipToolResult(report),
    is_error: false,
    ...(item.parentToolCallId ? { parent: item.parentToolCallId } : {}),
  });
}

function handlePlannerStep(deps: SyncChildDeps, item: TrackedSubagent, step: AgyTranscriptStep, models: readonly string[]): void {
  if (step.model) {
    const parsed = parseAgyTranscriptModel(step.model, models);
    if (parsed) {
      if (!item.emittedLink || parsed.model !== item.emittedModel) {
        item.emittedLink = true;
        item.emittedModel = parsed.model;
        emitSubagentEvent(deps.cb, item, "running", { model: parsed.model });
      }
      if (parsed.effort && item.emittedEffort !== parsed.effort && item.conversationId) {
        item.emittedEffort = parsed.effort;
        deps.cb.emit({ type: "effort", level: parsed.effort, agent_id: item.conversationId });
      }
    }
  }
  if (step.thinking?.trim()) deps.cb.emit({ type: "thinking", text: step.thinking.trim(), parent: item.toolCallId });
  if (step.content?.trim()) deps.cb.emit({ type: "text", text: step.content, parent: item.toolCallId });

  const calls = step.tool_calls ?? [];
  const truncatedToolCalls = Boolean(step.truncated_fields?.includes("tool_calls"));
  const callIds = item.plannerCallIds.get(step.step_index);
  for (let j = 0; j < calls.length; j++) {
    const tc = calls[j];
    const rawId = callIds?.[j];
    const toolId = rawId ? `${item.conversationId}:${rawId}` : `${item.conversationId}:step-${step.step_index}-${j}`;
    item.stepToToolId.set(step.step_index + 1 + j, toolId);
    const converted = convertAgySubagentTool(tc.name, tc.args, { parentConvId: item.parentConvId, mcpServers: deps.mcpServers, truncatedToolCalls });
    const fullHandback =
      converted.handbackMessage !== undefined && truncatedToolCalls && item.dbReportMessage
        ? item.dbReportMessage
        : converted.handbackMessage;
    const deferredHandback = converted.handbackMessage !== undefined && truncatedToolCalls && !item.dbReportMessage;
    const emittedCall =
      fullHandback !== undefined && fullHandback !== converted.handbackMessage
        ? toolUse.subagentHandback(fullHandback)
        : converted;
    item.toolUses++;
    item.lastTool = emittedCall.name;
    if (fullHandback !== undefined) {
      item.pendingHandbacks.set(toolId, { message: fullHandback, truncated: truncatedToolCalls && !item.dbReportMessage, deferredEmit: deferredHandback });
    }
    if (converted.nestedLaunch) item.pendingNestedLaunches.set(toolId, converted.nestedLaunch);
    if (!deferredHandback && !deps.toolState.emitted.has(toolId)) {
      deps.toolState.emitted.set(toolId, [toolId]);
      deps.cb.emit({ type: "tool_use", id: toolId, name: emittedCall.name, input: emittedCall.input, parent: item.toolCallId });
    }
  }
  const tokens = stepTokensOf(step);
  if (tokens !== null) item.tokens = tokens;
  item.processedSteps.add(step.step_index);
}

function emitClosedToolResult(deps: SyncChildDeps, parentToolCallId: string, id: string, classified: { isError: boolean; content: string }): void {
  if (deps.toolState.closed.has(id)) return;
  deps.toolState.closed.add(id);
  const resultIds = deps.toolState.emitted.get(id) ?? [id];
  for (const targetId of resultIds) {
    deps.cb.emit({ type: "tool_result", tool_use_id: targetId, content: classified.content, is_error: classified.isError, parent: parentToolCallId });
  }
}

function handleGenericStep(deps: SyncChildDeps, item: TrackedSubagent, step: AgyTranscriptStep): void {
  const classified = classifyGenericResult(step);
  if (classified.pending) return;
  const dbCallId = item.stepCallIds.get(step.step_index);
  const canonical = dbCallId ? `${item.conversationId}:${dbCallId}` : null;
  const mapped = item.stepToToolId.get(step.step_index);
  const toolId = canonical && deps.toolState.emitted.has(canonical) ? canonical : (mapped ?? canonical);
  item.processedSteps.add(step.step_index);
  if (!toolId) return;

  const launch = item.pendingNestedLaunches.get(toolId) ?? (mapped ? item.pendingNestedLaunches.get(mapped) : undefined);
  item.pendingNestedLaunches.delete(toolId);
  if (mapped) item.pendingNestedLaunches.delete(mapped);
  if (launch) {
    const created = !classified.isError && item.depth < MAX_NESTED_DEPTH ? parseCreatedSubagentOutput(classified.content) : null;
    if (created) {
      deps.onNestedChild(makeTracked({
        toolCallId: toolId,
        parentToolCallId: item.toolCallId,
        parentConvId: item.conversationId!,
        depth: item.depth + 1,
        description: launch.description,
        subagentType: launch.subagentType,
        conversationId: created.conversationId,
        logPath: created.logPath,
      }));
      return;
    }
  }

  const pendingHb = item.pendingHandbacks.get(toolId) ?? (mapped ? item.pendingHandbacks.get(mapped) : undefined);
  item.pendingHandbacks.delete(toolId);
  if (mapped) item.pendingHandbacks.delete(mapped);
  let targetId = toolId;
  let handbackReport: string | null = null;
  if (pendingHb) {
    handbackReport = pendingHb.truncated && item.dbReportMessage ? item.dbReportMessage : (pendingHb.message || item.dbReportMessage || "");
    if (pendingHb.deferredEmit) {
      const emitId = canonical ?? toolId;
      targetId = emitId;
      if (!deps.toolState.emitted.has(emitId)) {
        deps.toolState.emitted.set(emitId, [emitId]);
        deps.cb.emit({ type: "tool_use", id: emitId, ...toolUse.subagentHandback(handbackReport), parent: item.toolCallId });
      }
    }
  }

  emitClosedToolResult(deps, item.toolCallId, targetId, classified);
  // 子 DB 書込遅延時のフォールバック ID と後続の ACP 実 ID が重複した場合もフォールバック側を未閉じに残さない
  if (mapped && mapped !== targetId && deps.toolState.emitted.has(mapped)) {
    emitClosedToolResult(deps, item.toolCallId, mapped, classified);
  }
  if (handbackReport !== null && !classified.isError) completeSubagent(deps.cb, item, handbackReport);
}

/** 子会話 1 件の transcript と子 DB を増分同期し、思考・発言・ツール・結果・途中経過・完了を流す */
export function syncChild(deps: SyncChildDeps, item: TrackedSubagent, models: readonly string[], finalFlush: boolean): void {
  if (!item.conversationId || item.closed) return;
  const transcriptPath = resolveTranscriptPath(deps.agyDir, item.conversationId, item.logPath);
  const steps = transcriptPath ? readTranscriptDelta(transcriptPath, item.cursor, { finalFlush }) : [];
  if (steps.some((s) => (s.type === "PLANNER_RESPONSE" && (s.tool_calls?.length ?? 0) > 0) || s.type === "GENERIC")) {
    const childDb = path.join(deps.agyDir, "conversations", `${item.conversationId}.db`);
    const ids = readChildStepCallIds(childDb, item.dbCursor);
    item.dbCursor = ids.maxIdx;
    for (const [idx, list] of ids.plannerCalls) item.plannerCallIds.set(idx, list);
    for (const [idx, id] of ids.stepCallIds) item.stepCallIds.set(idx, id);
  }
  for (const step of steps) {
    if (item.closed || item.processedSteps.has(step.step_index)) continue;
    if (step.type === "PLANNER_RESPONSE") handlePlannerStep(deps, item, step, models);
    else if (step.type === "GENERIC") handleGenericStep(deps, item, step);
    else item.processedSteps.add(step.step_index);
  }
  if (!item.emittedLink && !item.closed) {
    item.emittedLink = true;
    emitSubagentEvent(deps.cb, item, "running");
  }
  // 無変化時の progressAt 更新で UI 側の stalled 検知を無効化しないよう、変化時だけ途中経過を通知する
  if (!item.closed && (item.toolUses > 0 || item.tokens !== undefined)) {
    const sig = JSON.stringify([item.toolUses, item.tokens ?? null, item.lastTool ?? null]);
    if (sig !== item.lastProgressSig) {
      item.lastProgressSig = sig;
      deps.cb.subagentProgress?.({
        task_id: item.conversationId,
        tool_use_id: item.toolCallId,
        description: item.description,
        ...(item.subagentType ? { subagent_type: item.subagentType } : {}),
        ...(item.emittedModel ? { model: item.emittedModel } : {}),
        status: "running",
        tool_uses: item.toolUses,
        ...(item.tokens !== undefined ? { tokens: item.tokens } : {}),
        ...(item.lastTool ? { last_tool: item.lastTool } : {}),
      });
    }
  }
}
