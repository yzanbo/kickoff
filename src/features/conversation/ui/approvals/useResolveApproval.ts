import { useEffect, useRef } from "react";
import type { Approval, ApprovalDecision } from "@shared/chat/approvalTypes";
import { approvalsApi } from "@/features/chat/ui";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { forgetApprovalDraft } from "./approvalDraftStore";

/**
 * 承認依頼・質問への回答を送る（送れたらカードごと消えるので送信中のまま。失敗したときだけ押し直せる）。
 * 送れたら、カードが外れるときにその承認の書きかけを消す（送れた直後に消すと、カードが消えるまでの間に入力が空に見えるため。
 * 回答待ちの一覧から消えたときの片付け startApprovalDraftCleanup でも消える）
 */
export function useResolve(approval: Pick<Approval, "id" | "chat_id">) {
  const { id, chat_id: chatId } = approval;
  const { busy, error, run } = useAction<"submit">();
  const resolved = useRef(false);
  useEffect(
    () => () => {
      if (resolved.current) forgetApprovalDraft(chatId, id);
    },
    [chatId, id],
  );
  const resolve = async (decision: ApprovalDecision) => {
    if (await run("submit", () => approvalsApi.resolveApproval(id, decision), { keepBusy: true })) resolved.current = true;
  };
  return { sending: busy !== null, error, resolve };
}
