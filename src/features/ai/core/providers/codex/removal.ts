// Codex の会話を app-server の thread/delete で消す。ファイルを直に消すと、分岐した会話が読めなくなるため。サブエージェントの会話は Codex が一緒に消す。
// 答えの形は codex-cli 0.179.0 で確かめた（npm run probe:sessions -- codex）
import { TimeoutError } from "@shared/foundation/time";
import { StdioRpcError, type StdioRpc } from "@/features/ai/core/providers/stdioRpc";
import { kept, oneAtATime, SESSION_COMMAND_TIMEOUT_MS, type SessionRemoval, type SessionRemoveResult } from "@/features/ai/core/providers/sessionRemoval";
import type { ThreadReadResponse } from "./protocol";
import { confirmedMissingThread } from "./turn";

export interface CodexRemovalDeps {
  /** codex の実行ファイルがあるか */
  installed(): boolean;
  /** 用事を 1 つ済ませる短い app-server（時間切れは TimeoutError） */
  session<T>(fn: (rpc: StdioRpc) => Promise<T>, timeoutMs: number): Promise<T>;
}

/** thread/delete の失敗の読み方。「参照されている」と「もうない」は同じ番号なので、文と会話の ID まで見る。知らない失敗は、消えたことにしない */
export function codexRemoveFailure(error: unknown, sessionId: string): SessionRemoveResult {
  if (confirmedMissingThread(error, sessionId, "thread/delete")) return { kind: "gone" };
  if (error instanceof StdioRpcError && error.message.includes("forked history still references it")) return kept("referenced");
  return kept(error instanceof TimeoutError ? "timeout" : "unknown_answer");
}

/** thread/read の「その会話はない」（読めない・壊れているは別の番号で答える） */
const threadNotFound = (error: unknown, sessionId: string): boolean =>
  error instanceof StdioRpcError && error.code === -32600 && error.message === `thread not loaded: ${sessionId}`;

export function codexSessionRemoval(deps: CodexRemovalDeps): SessionRemoval {
  return oneAtATime({
    async remove(sessionId, { stillUnused }) {
      if (!deps.installed()) return kept("cli_missing");
      try {
        return await deps.session<SessionRemoveResult>(async (rpc) => {
          if (!stillUnused()) return { kind: "in_use" };
          await rpc.request("thread/delete", { threadId: sessionId });
          return { kind: "gone" };
        }, SESSION_COMMAND_TIMEOUT_MS);
      } catch (e) {
        return deps.installed() ? codexRemoveFailure(e, sessionId) : kept("cli_missing");
      }
    },
    async exists(threadId) {
      if (!deps.installed()) return null;
      return deps
        .session((rpc) => rpc.request("thread/read", { threadId, includeTurns: false }), SESSION_COMMAND_TIMEOUT_MS)
        .then(() => true, (e: unknown) => (threadNotFound(e, threadId) ? false : null));
    },
    /** 会話の最初の発言（preview） */
    async labels(sessionIds) {
      const labels = new Map<string, string>();
      if (sessionIds.length === 0 || !deps.installed()) return labels;
      await deps
        .session(async (rpc) => {
          for (const threadId of sessionIds) {
            const read = await rpc.request<ThreadReadResponse>("thread/read", { threadId, includeTurns: false }).catch(() => null);
            if (read?.thread.preview) labels.set(threadId, read.thread.preview);
          }
        }, SESSION_COMMAND_TIMEOUT_MS)
        .catch(() => {});
      return labels;
    },
  });
}
