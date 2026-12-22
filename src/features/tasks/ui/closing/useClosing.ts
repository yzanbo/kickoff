// 片付けの選びを持って送る hook（片付けの知らせと取消のダイアログで同じ。違いは片付けたあとの状態 to だけ）
import { useState } from "react";
import type { ClosingBody, ClosingOutcome } from "@shared/tasks/closing";
import { confirm } from "@/foundation/ui/kit/ask";
import { closingPicksOf, commitsWarningOf, NO_SELECTION, selectionBlockOf } from "./closingModel";
import { closeTask, reloadClosingPlan, useClosingPlan } from "./closingStore";

export type Closing = ReturnType<typeof useClosing>;

export function useClosing(projectId: number, number: number, to: ClosingBody["to"]) {
  const { data: plan, error } = useClosingPlan(projectId, number);
  const [selection, setSelection] = useState(NO_SELECTION);
  const [busy, setBusy] = useState(false);
  /** 見せたあとで変わったので、消さずに出し直した理由 */
  const [changed, setChanged] = useState<string | null>(null);
  return {
    to,
    plan,
    /** 計画を調べられなかった理由（前に調べたものがあれば、それを出したままにする） */
    error: plan === undefined ? error : undefined,
    reload: () => reloadClosingPlan(projectId, number),
    selection,
    setSelection,
    busy,
    changed,
    /** この選びのままでは片付けられない理由。調べられなかったときは、何も消さずに進められる */
    blocked: plan === undefined ? (error === undefined ? "残っているものを調べています" : null) : selectionBlockOf(plan, selection),
    /** ほかの操作の間も、ボタンを止める（重ねて頼まない） */
    async run<T>(work: () => Promise<T>): Promise<T> {
      setBusy(true);
      try {
        return await work();
      } finally {
        setBusy(false);
      }
    },
    /** 選んだものを片付ける（たどれなくなるコミットがあれば、もう一度確かめる）。やめた・断られたら null */
    async submit(cancel_reason?: string): Promise<ClosingOutcome | null> {
      const warning = plan === undefined ? null : commitsWarningOf(plan, selection);
      if (warning !== null && !(await confirm({ title: "コミットごと消しますか？", message: warning, confirmLabel: "コミットごと消す", danger: true }))) return null;
      const outcome = await closeTask(projectId, number, {
        to,
        ...(cancel_reason === undefined ? {} : { cancel_reason }),
        archive_chats: selection.archive,
        picks: plan === undefined ? [] : closingPicksOf(plan, selection),
      });
      setChanged(outcome?.kind === "changed" ? outcome.reason : null);
      return outcome;
    },
  };
}
