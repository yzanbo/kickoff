import { useEffect } from "react";
import { readApprovals, subscribeApprovals } from "@/features/chat/ui";
import { pruneStoredApprovalDrafts } from "./approvals/approvalDraftStore";

/**
 * 回答待ちのカードの書きかけの片付け（メインのウィンドウの殻が 1 回だけ呼ぶ。保存は全ウィンドウで共有なので片付けは 1 か所で足りる）。
 * 回答待ちの一覧が届いた・変わったら、一覧にない承認の分を消す（スマホで答えた・時間切れ = approval_resolved で一覧から消える・コアを開き直して ID が変わった）。
 * 一覧がまだ届いていない間は消さない（届く前の空の一覧で、残すべき書きかけまで消さないように）。
 * チャットが消えたときの片付けは、chat の chatDrafts に登録したもの（contributes.ts）
 */
export function useDraftCleanup() {
  useEffect(() => {
    const prune = () => {
      const list = readApprovals();
      if (list) pruneStoredApprovalDrafts(new Set(list.map((a) => a.id)));
    };
    prune();
    return subscribeApprovals(prune);
  }, []);
}
