// 会話を写す（ACP の session/fork）。agy 1.5.24 で確かめた session/fork は会話を丸ごと写す（時点は指せず、新しい会話は前の会話の言葉を全部覚えていた）ので、
// chat は会話の最後の時点からの分岐・子チャットにだけ使い、ほかの時点は会話の記録で引き継ぐ（chat の sessionPoints.ts）
import type { StdioSpawn } from "@/features/ai/core/providers/stdioRpc";
import type { ProviderAuth } from "@/features/ai/core/providers/keys";
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { acpEnv } from "./config";
import type { SessionResponse } from "./protocol";
import { openAgent, type AcpAgentSpec } from "./turn";

/** 写すのに要るもの（AcpProvider が持つもの） */
export interface AcpCopyDeps {
  /** CLI の実体（なければ入っていない） */
  executable: string | null;
  spawnFor(command: string): StdioSpawn;
  spec: AcpAgentSpec & { installHint: string };
  baseEnv: Record<string, string | undefined>;
  /** ログインの仕方（1 回だけ聞くときと同じ設定の API キー。省けばサブスク） */
  authFor?: () => Promise<ProviderAuth>;
  /** ログインが要ると断られた失敗を案内に読み替える（AcpProvider.loginFailure） */
  loginFailure(error: unknown, params: Pick<ProviderTurnParams, "auth">): unknown;
}

/**
 * sessionId の会話を丸ごと写した新しい会話を作り、その ID を返す（実行の外。作業フォルダは元と同じ cwd を渡す。agy は別の cwd を渡しても元の cwd のまま動く）。
 * 写すだけでツールは動かさないので、包む砂場には入れず、権限の頼みはすべて断る。初期化の答えに写すメソッドの印（sessionCapabilities.fork）がなければ投げる
 */
export async function copyAcpSession(deps: AcpCopyDeps, sessionId: string, cwd: string): Promise<string> {
  const { spec } = deps;
  if (!deps.executable) throw new Error(spec.installHint);
  const params: Pick<ProviderTurnParams, "auth"> = deps.authFor ? { auth: await deps.authFor() } : {};
  const problem = spec.authProblem?.(params);
  if (problem) throw new Error(problem);
  const { rpc, init } = await openAgent(
    { launch: { spawn: deps.spawnFor(deps.executable), args: spec.args(params) }, spec },
    {
      env: acpEnv(deps.baseEnv, params, spec.keys),
      cwd,
      params,
      onServerRequest: async (method) => {
        if (method === "session/request_permission") return { outcome: { outcome: "cancelled" } };
        throw new Error(`Kickoff は ${method} に答えません`);
      },
    },
  ).catch((e: unknown) => Promise.reject(deps.loginFailure(e, params)));
  try {
    if (!init.agentCapabilities?.sessionCapabilities?.fork) throw new Error(`${spec.label} は会話を写すメソッド（session/fork）を持っていません`);
    const forked = await rpc.request<SessionResponse>("session/fork", { sessionId, cwd, mcpServers: [] }).catch((e: unknown) => Promise.reject(deps.loginFailure(e, params)));
    if (!forked.sessionId) throw new Error(`${spec.label} が写した会話の ID を返しませんでした`);
    return forked.sessionId;
  } finally {
    rpc.close();
  }
}
