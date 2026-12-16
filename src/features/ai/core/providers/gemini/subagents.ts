import os from "node:os";
import path from "node:path";
import type { ProviderCallbacks } from "@/features/ai/core/providers/types";
import type { AcpSubagentCall, AcpSubagentToolState, AcpSubagentTracker } from "@/features/ai/core/providers/acp/delegation";
import type { StopReason } from "@/features/ai/core/providers/acp/protocol";
import { readMaxStepIdx, readParentSubagentLinks, readParentSubagentNotices, type AgySubagentLink } from "./subagentRecords";
import { completeSubagent, makeTracked, syncChild, type SyncChildDeps, type TrackedSubagent } from "./subagentStepSync";

/** 実行中のサブエージェント記録とリンクを確かめる間隔（ms） */
const POLL_INTERVAL_MS = 500;

/** agy のデータ置き場（~/.gemini/antigravity-cli） */
export function agyDataDir(env: Record<string, string | undefined>): string {
  return path.join(env.HOME || os.homedir(), ".gemini", "antigravity-cli");
}

export interface AgySubagentTrackerOptions {
  sessionId: string;
  agyDir: string;
  knownModels: () => readonly string[];
  mcpServers?: readonly string[];
  resumed?: boolean;
  cb: Pick<ProviderCallbacks, "emit" | "subagentProgress">;
  toolState?: AcpSubagentToolState;
  onLinked: (conversationId: string, toolCallId: string) => void;
  pollMs?: number;
}

/**
 * Antigravity のサブエージェント起動を追跡し、親会話 DB・子 DB・transcript_full.jsonl（不在時 transcript.jsonl）から
 * 個体リンク・モデル・深さ・内部の思考/発言/ツール/結果・途中経過・個別完了・入れ子を同期して流す
 */
export function createAgySubagentTracker(opts: AgySubagentTrackerOptions): AcpSubagentTracker {
  const byToolId = new Map<string, TrackedSubagent>();
  const byConvId = new Map<string, string>();
  const cachedLinks = new Map<string, AgySubagentLink>();
  const cachedMessages = new Map<string, string>();
  const cachedIdles = new Map<string, string>();
  const toolState: AcpSubagentToolState = opts.toolState ?? { emitted: new Map(), closed: new Set() };
  const pollMs = opts.pollMs ?? POLL_INTERVAL_MS;
  const dbPathOf = (convId: string) => path.join(opts.agyDir, "conversations", `${convId}.db`);

  // session/resume 時は既存 DB の最大 idx から読み始め、過去ターンの残骸や過去の idle で誤完了しないようにする
  const initialCursor = opts.resumed ? readMaxStepIdx(dbPathOf(opts.sessionId)) : -1;
  const parentCursors = new Map<string, { linkCursor: number; noticeCursor: number }>([
    [opts.sessionId, { linkCursor: initialCursor, noticeCursor: initialCursor }],
  ]);
  const cursorOf = (convId: string) => {
    let cur = parentCursors.get(convId);
    if (!cur) {
      cur = { linkCursor: -1, noticeCursor: -1 };
      parentCursors.set(convId, cur);
    }
    return cur;
  };

  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const hasPending = () => [...byToolId.values()].some((t) => !t.closed);
  const stopTimer = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const consumeCachedMessage = (item: TrackedSubagent) => {
    if (!item.conversationId) return;
    const msg = cachedMessages.get(item.conversationId);
    if (msg === undefined) return;
    cachedMessages.delete(item.conversationId);
    if (!item.closed) item.dbReportMessage = msg;
  };

  const applyLink = (item: TrackedSubagent, link: AgySubagentLink) => {
    item.conversationId = link.conversationId;
    item.logPath = link.logPath;
    byConvId.set(link.conversationId, item.toolCallId);
    consumeCachedMessage(item);
    opts.onLinked(link.conversationId, item.toolCallId);
  };

  const syncDeps: SyncChildDeps = {
    agyDir: opts.agyDir,
    mcpServers: opts.mcpServers ?? [],
    toolState,
    cb: opts.cb,
    onNestedChild: (child) => {
      byToolId.set(child.toolCallId, child);
      if (child.conversationId) {
        byConvId.set(child.conversationId, child.toolCallId);
        consumeCachedMessage(child);
        opts.onLinked(child.conversationId, child.toolCallId);
      }
    },
  };

  const sync = (finalFlush = false) => {
    const needLink = new Set<string>();
    for (const item of byToolId.values()) {
      if (item.closed || item.conversationId) continue;
      const cached = cachedLinks.get(item.toolCallId);
      if (cached) applyLink(item, cached);
      else needLink.add(item.toolCallId);
    }
    if (needLink.size > 0) {
      const cur = cursorOf(opts.sessionId);
      const links = readParentSubagentLinks(dbPathOf(opts.sessionId), needLink, {
        afterIdx: cur.linkCursor,
        onCursor: (idx) => {
          if (idx > cur.linkCursor) cur.linkCursor = idx;
        },
        onAnyLink: (link) => cachedLinks.set(link.toolCallId, link),
      });
      for (const [toolCallId, link] of links) {
        const item = byToolId.get(toolCallId);
        if (item) applyLink(item, link);
      }
    }

    const scannedParents = new Set<string>();
    const collectParentNotices = (parentId: string) => {
      if (scannedParents.has(parentId)) return;
      scannedParents.add(parentId);
      const cur = cursorOf(parentId);
      const { notices, maxIdx } = readParentSubagentNotices(dbPathOf(parentId), cur.noticeCursor);
      if (maxIdx > cur.noticeCursor) cur.noticeCursor = maxIdx;
      for (const notice of notices) {
        const toolId = byConvId.get(notice.conversationId);
        const item = toolId ? byToolId.get(toolId) : undefined;
        if (notice.kind === "message") {
          if (item) {
            if (!item.closed) item.dbReportMessage = notice.content;
          } else {
            cachedMessages.set(notice.conversationId, notice.content);
          }
        } else if (!item?.closed) {
          cachedIdles.set(notice.conversationId, notice.response);
        }
      }
    };

    // 親 DB の agent_message を先に取得し、省略形式の transcript.jsonl 切り詰め時にも報告全文を補完できるようにする
    for (const t of byToolId.values()) {
      if (t.conversationId && !t.closed) collectParentNotices(t.parentConvId);
    }

    const models = opts.knownModels();
    const synced = new Set<string>();
    for (;;) {
      let progressed = false;
      for (;;) {
        const next = [...byToolId.values()].find((t) => t.conversationId && !t.closed && !synced.has(t.toolCallId));
        if (!next) break;
        synced.add(next.toolCallId);
        progressed = true;
        collectParentNotices(next.parentConvId);
        syncChild(syncDeps, next, models, finalFlush);
      }
      for (const [convId, response] of [...cachedIdles]) {
        const toolId = byConvId.get(convId);
        const item = toolId ? byToolId.get(toolId) : undefined;
        if (!item) continue;
        cachedIdles.delete(convId);
        if (item.closed) continue;
        progressed = true;
        syncChild(syncDeps, item, models, true);
        if (!item.closed) completeSubagent(opts.cb, item, item.dbReportMessage || response || "");
      }
      if (!progressed) break;
    }

    if (!hasPending()) stopTimer();
  };

  const ensureTimer = () => {
    if (stopped || timer !== null || pollMs <= 0 || !hasPending()) return;
    timer = setInterval(() => sync(), pollMs);
    timer.unref?.();
  };

  return {
    noteLaunch(toolCallId: string, call: AcpSubagentCall): void {
      if (!byToolId.has(toolCallId)) {
        byToolId.set(toolCallId, makeTracked({
          toolCallId,
          parentToolCallId: null,
          parentConvId: opts.sessionId,
          depth: 1,
          description: call.description,
          subagentType: call.subagentType,
          conversationId: null,
          logPath: null,
        }));
      }
      sync();
      ensureTimer();
    },
    dropLaunch(toolCallId: string): void {
      const item = byToolId.get(toolCallId);
      byToolId.delete(toolCallId);
      cachedLinks.delete(toolCallId);
      if (item?.conversationId) {
        byConvId.delete(item.conversationId);
        cachedMessages.delete(item.conversationId);
        cachedIdles.delete(item.conversationId);
      }
      if (!hasPending()) stopTimer();
    },
    resolveSession(subSessionId: string): string | null {
      const known = byConvId.get(subSessionId);
      if (known) return known;
      sync();
      return byConvId.get(subSessionId) ?? null;
    },
    isClosed: (toolCallId: string): boolean => byToolId.get(toolCallId)?.closed === true,
    stop(stopReason?: StopReason): void {
      if (stopped) return;
      stopped = true;
      stopTimer();
      if (stopReason === undefined || stopReason === "end_turn") {
        sync(true);
        if (stopReason === "end_turn") {
          for (const item of [...byToolId.values()].reverse()) {
            if (item.parentToolCallId === null || item.closed) continue;
            item.closed = true;
            opts.cb.emit({ type: "tool_result", tool_use_id: item.toolCallId, content: "", is_error: false, parent: item.parentToolCallId });
          }
        }
      }
      cachedMessages.clear();
      cachedIdles.clear();
    },
  };
}
