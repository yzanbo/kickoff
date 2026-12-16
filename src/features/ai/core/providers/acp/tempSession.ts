// ACP の一時フォルダでのセッション実行・権限拒否・終了時破棄（provider.ts から分離）
import os from "node:os";
import type { StdioRpc } from "@/features/ai/core/providers/stdioRpc";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { openOutside, type AcpOutsideDeps } from "./agent";
import type { AcpLoginWatch } from "./auth";
import type { AcpCatalog } from "./catalog";
import type { RequestPermissionRequest, SessionNotification, SessionResponse } from "./protocol";

export interface AcpTempSessionDeps {
  label: string;
  outside: AcpOutsideDeps;
  loginWatch: AcpLoginWatch | null;
  catalog: AcpCatalog | null;
  loginFailure(error: unknown, params: Pick<ProviderTurnParams, "auth">): unknown;
}

/**
 * 一時フォルダ（作業場所の決まりのファイルを読ませない）の新しい会話で用事を済ませる。権限の頼みはすべて断る。
 * 終わったら会話を消す（消すメソッドがなければ閉じる。CLI の会話の記録に残りうる）。開いた答えはログインの様子とモデルの一覧にも使う
 */
export async function runAcpTempSession<T>(
  deps: AcpTempSessionDeps,
  onUpdate: (update: SessionNotification["update"]) => void,
  use: (rpc: StdioRpc, sessionId: string, session: SessionResponse) => Promise<T>,
): Promise<T> {
  const cwd = os.tmpdir();
  let sessionId: string | null = null;
  const { rpc, init, auth } = await openOutside(deps.outside, cwd, {
    // 会話は 1 つだけなので、会話を開いた答えより先に届いた知らせ（ID がまだ分からない）も受ける
    onNotification: (method, raw) => {
      const p = raw as SessionNotification;
      if (method === "session/update" && (sessionId === null || p.sessionId === sessionId)) onUpdate(p.update);
    },
    onServerRequest: async (method, raw) => {
      if (method !== "session/request_permission") throw new Error(`Kickoff は ${method} に答えません`);
      const reject = (raw as RequestPermissionRequest).options.find((o) => o.kind.startsWith("reject"));
      return reject ? { outcome: { outcome: "selected", optionId: reject.optionId } } : { outcome: { outcome: "cancelled" } };
    },
  });
  try {
    const session = await rpc.request<SessionResponse>("session/new", { cwd, mcpServers: [] }).catch((e: unknown) => {
      throw deps.loginFailure(e, auth);
    });
    deps.loginWatch?.opened(session, auth);
    deps.catalog?.noteConfig(session.configOptions);
    sessionId = session.sessionId ?? null;
    if (!sessionId) throw new Error(`${deps.label} がセッションの ID を返しませんでした`);
    const result = await use(rpc, sessionId, session);
    const caps = init.agentCapabilities?.sessionCapabilities;
    if (caps?.delete) await rpc.request("session/delete", { sessionId }).catch(() => {});
    else if (caps?.close) await rpc.request("session/close", { sessionId }).catch(() => {});
    return result;
  } finally {
    rpc.close();
  }
}
