// 会話を写す（ACP の session/fork）。agy 1.5.24 で確かめた session/fork は会話を丸ごと写す（時点は指せず、新しい会話は前の会話の言葉を全部覚えていた）ので、
// chat は会話の最後の時点からの分岐・子チャットにだけ使い、ほかの時点は会話の記録で引き継ぐ（chat の continuation.ts）
import type { ProviderTurnParams } from "@/features/ai/core/providers/types";
import { SessionMissingError } from "@/features/ai/core/providers/sessionMissing";
import type { SessionResponse } from "./protocol";
import { openOutside, type AcpOutsideDeps } from "./agent";

/** 写すのに要るもの（AcpProvider が持つもの） */
export interface AcpCopyDeps extends AcpOutsideDeps {
  /** ログインが要ると断られた失敗を案内に読み替える（AcpProvider.loginFailure） */
  loginFailure(error: unknown, params: Pick<ProviderTurnParams, "auth">): unknown;
}

/**
 * sessionId の会話を丸ごと写した新しい会話を作り、その ID を返す（実行の外。作業フォルダは元と同じ cwd を渡す。agy は別の cwd を渡しても元の cwd のまま動く）。
 * 写すだけでツールは動かさないので、権限の頼みはすべて断る。初期化の答えに写すメソッドの印（sessionCapabilities.fork）がなければ投げる
 */
export async function copyAcpSession(deps: AcpCopyDeps, sessionId: string, cwd: string): Promise<string> {
  const { spec } = deps;
  const { rpc, init, auth } = await openOutside(
    deps,
    cwd,
    {
      onServerRequest: async (method) => {
        if (method === "session/request_permission") return { outcome: { outcome: "cancelled" } };
        throw new Error(`Kickoff は ${method} に答えません`);
      },
    },
    deps.loginFailure,
  );
  try {
    if (!init.agentCapabilities?.sessionCapabilities?.fork) throw new Error(`${spec.label} は会話を写すメソッド（session/fork）を持っていません`);
    const forked = await rpc.request<SessionResponse>("session/fork", { sessionId, cwd, mcpServers: [] }).catch(async (e: unknown) => {
      // 失敗の文だけで決めず、本体もないと確かめられたときだけ「会話がない」にする
      if (spec.sessionMissing?.(e) && (await spec.sessionExists?.(sessionId, deps.baseEnv)) === false) throw new SessionMissingError(spec.label);
      throw deps.loginFailure(e, auth);
    });
    if (!forked.sessionId) throw new Error(`${spec.label} が写した会話の ID を返しませんでした`);
    return forked.sessionId;
  } finally {
    rpc.close();
  }
}
