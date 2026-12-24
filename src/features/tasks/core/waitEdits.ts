// 完了待ちを付ける・外す・理由を直す・「✓ 待ちが終わりました」を付ける・消す。決まりの本文は docs/task-waits.md。
// 付ける前の検査（prepare）は保存（apply）と同じ計画を通す（AI の edit_task は承認を聞く前に全部確かめ、聞いたあとで断らないため）。
// 作業中（ロック）では断らない: 待ちは作業を止めない印で、状態もステップも変えない
import { formatTaskNumber, isClosedState } from "@shared/chat/chatTask";
import type { Project } from "@shared/projects/types";
import type { EndedWait } from "@shared/tasks/closing";
import { taskNameOf } from "@shared/tasks/names";
import type { Actor } from "@shared/tasks/types";
import { waitPickBlock, waitReasonOf, type NewTaskWait, type TaskWait, type TaskWaitsBody } from "@shared/tasks/waits";
import { tx } from "@/foundation/core/db/tx";
import { Conflict, Invalid } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";
import { allWaitsDone, showsWaitsEnded } from "./waitModel";

/** 完了・取消のタスクに足す・理由を直すのを断る文（記録が残っていれば、外すことはできる） */
const CLOSED_WAITER = "完了・取消のタスクには完了待ちを付けられません（外すことだけできます）";

/** これから変えるもの（検査は済んでいる） */
interface WaitPlan {
  task: TaskRow;
  removed: TaskWait[];
  reasons: { id: number; reason: string | null }[];
  /** 新しく付ける相手 */
  added: NewTaskWait[];
}

/** 変えたもの（added は新しく付いた待ちだけ。もう付いていた相手の理由を直した分は reasons） */
export interface WaitChange {
  added: TaskWait[];
  removed: TaskWait[];
  reasons: TaskWait[];
}

/** 完了にした相手（row）を待っていて、残りの待ちがなくなったタスクに「✓」を付ける（完了にするのと同じトランザクションで呼ぶ）。付けたタスクを返す */
export function endWaits(s: TaskService, row: Pick<TaskRow, "project_id" | "number">, now: string): EndedWait[] {
  return s.waits.waitersOf(row.project_id, [row.number]).flatMap((waiter) => {
    if (!allWaitsDone(waiter.state, s.waits.list(waiter.id))) return [];
    s.tasks.update(waiter.id, { waits_ended_at: now });
    return [{ number: waiter.number, name: taskNameOf(waiter.folder) }];
  });
}

export function createWaitEdits(s: TaskService) {
  /** 何を変えるかを決める（1 つでも変えられなければ断る）。順に、外す → 理由を直す → 足す（外してから足せるように） */
  const planOf = (project: Project, number: number, body: TaskWaitsBody): WaitPlan => {
    const task = s.require(project, number);
    s.closing.refuse(task.id);
    if (isClosedState(task.state) && body.add.length + body.reasons.length > 0) throw new Conflict(CLOSED_WAITER);
    const waits = s.waits.list(task.id);
    // もうないものを外すのは、済んだことなので断らない
    const removed = waits.filter((w) => body.remove.includes(w.id));
    const kept = waits.filter((w) => !removed.includes(w));
    const reasons = new Map<number, string | null>();
    for (const { id, reason } of body.reasons) {
      // 書いた理由が黙って消えないように断る
      if (!kept.some((w) => w.id === id)) throw new Conflict("この待ちは、ほかで外されています。画面を開き直してください");
      reasons.set(id, waitReasonOf(reason));
    }
    const edges = s.waits.edges(project.id).filter((e) => e.from !== number || kept.some((w) => w.number === e.to));
    const added = new Map<number, NewTaskWait>();
    for (const { number: target, reason: written } of body.add) {
      const reason = waitReasonOf(written);
      const same = kept.find((w) => w.number === target);
      if (same) {
        if (reason !== null) reasons.set(same.id, reason);
        continue;
      }
      const row = s.tasks.get(project.id, target);
      if (!row) throw new Invalid(`${formatTaskNumber(target)} は待てません: タスクが見つかりません`);
      const blocked = waitPickBlock(number, row, edges);
      if (blocked !== null) throw new Invalid(`${formatTaskNumber(target)} は待てません: ${blocked}`);
      added.set(target, { number: target, reason: reason ?? added.get(target)?.reason ?? null });
    }
    const changed = [...reasons].flatMap(([id, reason]) => (kept.some((w) => w.id === id && w.reason !== reason) ? [{ id, reason }] : []));
    return { task, removed, reasons: changed, added: [...added.values()] };
  };

  return {
    /** 付けられるか・変えられるかを、保存せずに確かめ、何が変わるかを返す（断るなら投げる） */
    prepare: (project: Project, number: number, body: TaskWaitsBody): Omit<WaitPlan, "task"> => planOf(project, number, body),

    /** 差分を保存する（1 つでも断ったら全部変えない。検査と保存を 1 つの IMMEDIATE トランザクションにする = 2 か所から同時に付けて待ち合いにならないように） */
    async apply(project: Project, number: number, body: TaskWaitsBody, actor: Actor): Promise<WaitChange> {
      const { task, change } = tx(
        s.db,
        () => {
          const plan = planOf(project, number, body);
          for (const w of plan.removed) s.waits.remove(w.id);
          for (const { id, reason } of plan.reasons) s.waits.setReason(id, reason);
          const ids = plan.added.map((w) => s.waits.add(plan.task.id, w.number, w.reason));
          const now = s.waits.list(plan.task.id);
          const pick = (wanted: readonly number[]) => now.filter((w) => wanted.includes(w.id));
          const change: WaitChange = { added: pick(ids), removed: plan.removed, reasons: pick(plan.reasons.map((r) => r.id)) };
          const named = (list: readonly TaskWait[]) => list.map(({ number: n, name }) => ({ number: n, name }));
          if (change.removed.length > 0) s.records.events.add(plan.task.id, actor, { kind: "waits_removed", waits: named(change.removed) });
          if (change.added.length > 0) s.records.events.add(plan.task.id, actor, { kind: "waits_added", waits: named(change.added) });
          // 「✓」は、待っていた相手が完了したことの知らせ。自分で待ちを変えたら、もう当たらない（理由だけなら残す）
          if (change.added.length + change.removed.length > 0) s.tasks.update(plan.task.id, { waits_ended_at: null });
          return { task: plan.task, change };
        },
        "immediate",
      );
      if (change.added.length + change.removed.length + change.reasons.length > 0) await s.afterTaskChange(project, task, { chats: true });
      return change;
    },

    /**
     * 人が自分でそのタスクを開いたので「✓」を消す。見えていないとき（出ていない・相手が作業に戻っていて隠れている）は変えない
     * （見ていない「✓」を消すと、相手が完了に戻っても出なくなるため）。控えに書かない値なので、控えは書き直さない
     */
    seen(project: Project, number: number): void {
      const task = s.require(project, number);
      if (!showsWaitsEnded(task, s.waits.list(task.id))) return;
      s.tasks.update(task.id, { waits_ended_at: null });
      s.changed(project, number);
    },
  };
}
