// 1 回の作業の文脈（AiTurn）をチャットと実行の API から作る。ツールが利用者に聞くカードは、実行の承認（requestApproval）に渡す
import type { AiApprovalCard, AiTurn, LateAnswer } from "@/foundation/core/aiTools/tool";
import type { ApprovalDecision } from "@shared/chat/approvalTypes";
import type { Chat } from "@shared/chat/types";

/** 実行の承認の関数（プロバイダーの callbacks.requestApproval） */
type RequestApproval = (request: { kind: "permission" } & AiApprovalCard, signal: AbortSignal) => Promise<ApprovalDecision>;

/**
 * chat の今回の作業の文脈（workdir はその作業場所。止めたら signal で止まり、聞いている途中なら断りで返る。perTurn は実行に足すもの（contributor）と同じ入れ物。
 * lateAnswer はツールの待ち時間に上限のある AI だけ（lateTools.ts）
 */
export function aiTurnOf(chat: Pick<Chat, "id" | "project_id" | "provider">, workdir: string, requestApproval: RequestApproval, signal: AbortSignal, perTurn: AiTurn["perTurn"], lateAnswer?: LateAnswer): AiTurn {
  return {
    chatId: chat.id,
    projectId: chat.project_id,
    provider: chat.provider,
    workdir,
    signal,
    async ask(card) {
      const decision = await requestApproval({ kind: "permission", ...card }, signal);
      if (decision.action === "allow" || decision.action === "allow_always") return { action: decision.action };
      return { action: "deny", message: decision.action === "deny" ? (decision.message ?? null) : null };
    },
    perTurn,
    ...(lateAnswer ? { lateAnswer } : {}),
  };
}
