import { useEffect } from "react";
import { onServerEvent } from "@/foundation/ui/api/events";
import { readApprovals, subscribeApprovals } from "@/features/chat/ui";
import { forgetChatApprovalDrafts, pruneStoredApprovalDrafts } from "./approvals/approvalDraftStore";
import { forgetNewChildDraft } from "./screens/newChildDraft";
import { clearStoredIds } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { isBubbleEditOf } from "./messages/bubbleEditKeys";

/**
 * conversation が残す書きかけの片付け（メインのウィンドウの殻が 1 回だけ呼ぶ。保存は全ウィンドウで共有なので片付けは 1 か所で足りる）。
 * 回答待ちのカードの書きかけは、回答待ちの一覧が届いた・変わったら、一覧にない承認の分を消す（スマホで答えた・時間切れ = approval_resolved で一覧から消える・コアを開き直して ID が変わった）。
 * 一覧がまだ届いていない間は消さない（届く前の空の一覧で、残すべき書きかけまで消さないように）。チャットを消したらそのチャットの分と、送った発言の書き直しと、そのチャットを親にした新しい子チャットの書きかけを消す
 */
export function useDraftCleanup() {
  useEffect(() => {
    const prune = () => {
      const list = readApprovals();
      if (list) pruneStoredApprovalDrafts(new Set(list.map((a) => a.id)));
    };
    prune();
    const offList = subscribeApprovals(prune);
    const offDeleted = onServerEvent("chat_deleted", (e) => {
      forgetChatApprovalDrafts(e.id);
      forgetNewChildDraft(e.id);
      clearStoredIds(storage.settings.bubbleEdit, (key) => isBubbleEditOf(key, e.id));
    });
    return () => {
      offList();
      offDeleted();
    };
  }, []);
}
