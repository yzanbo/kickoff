// 片付けの選びを持って送る hook（片付けの知らせと取消のダイアログで同じ。違いは片付けたあとの状態 to だけ）
import { useState } from "react";
import type { ClosingBody, ClosingOutcome } from "@shared/tasks/closing";
import { confirm } from "@/foundation/ui/kit/ask";
import { useTaskDetail } from "@/features/tasks/ui/stores";
import { confirmDoneWaits, showEndedWaits } from "@/features/tasks/ui/waits/waitActions";
import { NO_SELECTION } from "./closingModel";
import { closingPicksOf, commitsWarningOf, countedOutOf, NOTHING_COUNTED_OUT, selectionBlockOf } from "./closingPicksModel";
import { closeTask, putChangedPlan, reloadClosingPlan, useClosingPlan } from "./closingStore";
import { useRemoteChecks } from "./useRemoteChecks";

export type Closing = ReturnType<typeof useClosing>;

export function useClosing(projectId: number, number: number, to: ClosingBody["to"]) {
  // 完了待ちの確かめに使う（取消では聞かないので読まない）
  const waiter = useTaskDetail(projectId, to === "done" ? number : null).data?.task;
  const { data: base, error } = useClosingPlan(projectId, number, NOTHING_COUNTED_OUT);
  // GitHub 側の答えは待たない（届くまでも片付けられ、そのときは GitHub 側を消さない）
  const { checks, recheck } = useRemoteChecks(projectId, number, base);
  const [selection, setSelection] = useState(NO_SELECTION);
  const [busy, setBusy] = useState(false);
  /** 見せたあとで変わったので、消さずに出し直した理由 */
  const [changed, setChanged] = useState<string | null>(null);
  // 2 つ以上のブランチを消すと選んだか、GitHub の答えが届いたら、まとめて数え直した計画を使う（届くまでは選ぶ前の計画を出し、押せなくする）
  const out = countedOutOf(base, selection, checks);
  const counted = useClosingPlan(projectId, number, out);
  const plan = counted.data ?? base;
  const recounting = counted.data === undefined && counted.error === undefined;
  return {
    to,
    plan,
    checks,
    /** GitHub 側だけをもう一度確かめる */
    recheck,
    /** 計画を調べられなかった理由（前に調べたものがあれば、それを出したままにする） */
    error: plan === undefined ? error : undefined,
    reload: () => reloadClosingPlan(projectId, number),
    selection,
    setSelection,
    busy,
    changed,
    /** この選びのままでは片付けられない理由。調べられなかったときは、何も消さずに進められる（数え直せなかったときは、押したときにコアが確かめる） */
    blocked: plan === undefined ? (error === undefined ? "残っているものを調べています" : null) : recounting ? "消すと失うものを数え直しています" : selectionBlockOf(plan, selection),
    /** ほかの操作の間も、ボタンを止める（重ねて頼まない） */
    run<T>(work: () => Promise<T>): Promise<T> {
      setBusy(true);
      return work().finally(() => setBusy(false));
    },
    /** 選んだものを片付ける（済んでいない完了待ち・たどれなくなるコミットがあれば、その順に確かめる）。やめた・断られたら null */
    async submit(cancel_reason?: string): Promise<ClosingOutcome | null> {
      if (waiter && !(await confirmDoneWaits(waiter))) return null;
      const warning = plan === undefined ? null : commitsWarningOf(plan, selection);
      if (warning !== null && !(await confirm({ title: "コミットごと消しますか？", message: warning, confirmLabel: "コミットごと消す", danger: true }))) return null;
      const outcome = await closeTask(projectId, number, {
        to,
        ...(cancel_reason === undefined ? {} : { cancel_reason }),
        archive_chats: selection.archive,
        picks: plan === undefined ? [] : closingPicksOf(plan, selection, checks),
        counted: { remotes: out.remotes, merged: out.merged },
      });
      if (outcome?.kind === "changed") putChangedPlan(projectId, number, out, outcome.plan);
      // 計画は取り直されるので、GitHub 側もいまの様子にそろえる（一部だけ片付いたあとに、前の答えの行を残さない）
      if (outcome !== null) recheck();
      setChanged(outcome?.kind === "changed" ? outcome.reason : null);
      // お知らせはウィンドウの部品なので、完了になってこの枠が消えても出る
      if (outcome?.kind === "finished") showEndedWaits(projectId, outcome.ended_waits);
      return outcome;
    },
  };
}
