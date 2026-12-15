import os from "node:os";
import path from "node:path";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import type { AcpSubagentCall, AcpSubagentTracker } from "@/features/ai/core/providers/acp/delegation";
import { defaultTranscriptPath, parseAgyTranscriptModel, readParentSubagentLinks, readTranscriptModel, type ParsedAgyModel } from "./subagentRecords";

/** 実行中に未解決のサブエージェントを確かめる間隔（ms） */
const POLL_INTERVAL_MS = 500;

/** agy のデータ置き場（~/.gemini/antigravity-cli） */
export function agyDataDir(env: Record<string, string | undefined>): string {
  return path.join(env.HOME || os.homedir(), ".gemini", "antigravity-cli");
}

interface TrackedSubagent {
  toolCallId: string;
  description: string;
  subagentType: string | null;
  conversationId: string | null;
  logPath: string | null;
  emittedLink: boolean;
  emittedModel: string | null;
  emittedEffort: string | null;
}

export interface AgySubagentTrackerOptions {
  sessionId: string;
  agyDir: string;
  knownModels: () => readonly string[];
  cb: Pick<ProviderCallbacks, "emit">;
  onLinked: (conversationId: string, toolCallId: string) => void;
  pollMs?: number;
}

/**
 * Antigravity のサブエージェント起動を追跡し、親会話 DB と子 transcript.jsonl から
 * 各個体の会話 ID・実行モデル・推論の深さを確定でき次第 subagent / effort 記録として流す
 */
export function createAgySubagentTracker(opts: AgySubagentTrackerOptions): AcpSubagentTracker {
  const byToolId = new Map<string, TrackedSubagent>();
  const byConvId = new Map<string, string>();
  const dbPath = path.join(opts.agyDir, "conversations", `${opts.sessionId}.db`);
  const pollMs = opts.pollMs ?? POLL_INTERVAL_MS;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const hasPending = () => [...byToolId.values()].some((t) => !t.conversationId || !t.emittedModel);

  const stopTimer = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const sync = () => {
    const needLink = new Set<string>();
    for (const item of byToolId.values()) {
      if (!item.conversationId) needLink.add(item.toolCallId);
    }
    if (needLink.size > 0) {
      const links = readParentSubagentLinks(dbPath, needLink);
      for (const [toolCallId, link] of links) {
        const item = byToolId.get(toolCallId);
        if (!item) continue;
        item.conversationId = link.conversationId;
        item.logPath = link.logPath;
        byConvId.set(link.conversationId, toolCallId);
        opts.onLinked(link.conversationId, toolCallId);
      }
    }

    const models = opts.knownModels();
    for (const item of byToolId.values()) {
      if (!item.conversationId) continue;
      let parsed: ParsedAgyModel | null = null;
      if (!item.emittedModel) {
        const raw = readTranscriptModel(item.logPath ?? defaultTranscriptPath(opts.agyDir, item.conversationId));
        if (raw) parsed = parseAgyTranscriptModel(raw, models);
      }
      if (parsed) {
        item.emittedLink = true;
        item.emittedModel = parsed.model;
        opts.cb.emit({
          type: "subagent",
          task_id: item.conversationId,
          tool_use_id: item.toolCallId,
          description: item.description,
          ...(item.subagentType ? { subagent_type: item.subagentType } : {}),
          status: "running",
          model: parsed.model,
        });
        if (parsed.effort && item.emittedEffort !== parsed.effort) {
          item.emittedEffort = parsed.effort;
          opts.cb.emit({ type: "effort", level: parsed.effort, agent_id: item.conversationId });
        }
      } else if (!item.emittedLink) {
        item.emittedLink = true;
        opts.cb.emit({
          type: "subagent",
          task_id: item.conversationId,
          tool_use_id: item.toolCallId,
          description: item.description,
          ...(item.subagentType ? { subagent_type: item.subagentType } : {}),
          status: "running",
        });
      }
    }

    if (!hasPending()) stopTimer();
  };

  const ensureTimer = () => {
    if (stopped || timer !== null || pollMs <= 0 || !hasPending()) return;
    timer = setInterval(sync, pollMs);
    timer.unref?.();
  };

  return {
    noteLaunch(toolCallId: string, call: AcpSubagentCall): void {
      if (!byToolId.has(toolCallId)) {
        byToolId.set(toolCallId, {
          toolCallId,
          description: call.description,
          subagentType: call.subagentType,
          conversationId: null,
          logPath: null,
          emittedLink: false,
          emittedModel: null,
          emittedEffort: null,
        });
      }
      sync();
      ensureTimer();
    },
    resolveSession(subSessionId: string): string | null {
      const known = byConvId.get(subSessionId);
      if (known) return known;
      sync();
      return byConvId.get(subSessionId) ?? null;
    },
    stop(): void {
      if (stopped) return;
      stopped = true;
      stopTimer();
      sync();
    },
  };
}
