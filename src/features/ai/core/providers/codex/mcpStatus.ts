// Codex の MCP サーバーの起動の様子（mcpServer/startupStatus/updated）を、このチャットのスレッドの分だけ集めて知らせる（ProviderCallbacks.mcpStatus）。
// 知らせはスレッドを開いた応答と同じ読みの中で届き、Kickoff がスレッドの ID を受け取る前に来るので、スレッドごとに貯めておき、ID が分かったら出す。
// フックの信頼を聞く一時のスレッド（hookTrust.ts）の知らせは、ID が違うので出さない
import type { McpServerStatus, McpState } from "@shared/ai/mcpStatus";
import type { McpServerStatusUpdatedNotification } from "./protocol";

/** 起動の様子 → Kickoff の状態（取りやめは失敗。作業の途中では起動し直さないので、次の作業で、もう一度つなぐ） */
function stateOf(n: McpServerStatusUpdatedNotification): McpState {
  if (n.status === "starting") return "pending";
  if (n.status === "ready") return "connected";
  return n.failureReason === "reauthenticationRequired" ? "needs_auth" : "failed";
}

export function createCodexMcpStatus(onStatus: (servers: McpServerStatus[]) => void, kickoffNames: ReadonlySet<string>) {
  const byThread = new Map<string, Map<string, McpServerStatus>>();
  let threadId: string | null = null;
  const publish = () => {
    const servers = threadId === null ? undefined : byThread.get(threadId);
    if (servers) onStatus([...servers.values()]);
  };
  return {
    /** 起動の様子の知らせ（スレッドの ID がない知らせは、このチャットのスレッドのものとして受ける） */
    note(n: McpServerStatusUpdatedNotification) {
      const key = n.threadId ?? threadId;
      if (key === null || kickoffNames.has(n.name)) return;
      const servers = byThread.get(key) ?? new Map<string, McpServerStatus>();
      byThread.set(key, servers);
      const error = n.status === "cancelled" ? (n.error ?? "MCP サーバーの起動が取りやめになりました") : n.error;
      servers.set(n.name, { name: n.name, scope: null, state: stateOf(n), error });
      if (key === threadId) publish();
    },
    /** このチャットのスレッドを開いた（それまでに届いた分を出す） */
    opened(id: string) {
      threadId = id;
      publish();
    },
  };
}
