// ステップを変える（足す・書き換える・チェック・完了条件の印・並べ替え・消す）。誰が変えたか（人・AI）を残す。
// 人はどのリストのステップもいつでも変えられる。AI に許す範囲（チェックの付いた行は変えない）は AI のツールが先に確かめる（stepListModel.ts の aiStepBlock）
import type { Project } from "@shared/projects/types";
import type { Actor, NewStepBody, TaskStep } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { tx } from "@/foundation/core/db/tx";
import { Invalid, NotFound } from "@/foundation/core/errors";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";
import { addPlaceOf } from "./stepListModel";
import { currentListFor } from "./stepLists";

export function createStepEdits(s: TaskService, clock: Pick<Clock, "iso">) {
  const stepOf = (t: TaskRow, stepId: number): TaskStep => {
    const step = s.steps.get(t.id, stepId);
    if (!step) throw new NotFound("ステップが見つかりません");
    return step;
  };
  const textOf = (text: string): string => {
    const t = text.trim();
    if (!t) throw new Invalid("ステップの文を書いてください");
    return t;
  };
  /** リストの行を足す（after を渡したらその行のリスト、list_id を渡したらそのリスト、どちらもなければいまのリスト） */
  const addRun = (t: TaskRow, body: NewStepBody): TaskStep => {
    const text = textOf(body.text);
    const goal = body.goal === true;
    if (goal && body.after !== undefined) throw new Invalid("完了条件にする行は、位置を指定せずに足してください（いちばん下に入ります）");
    const after = body.after != null ? stepOf(t, body.after) : null;
    if (after && body.list_id !== undefined && after.list_id !== body.list_id) throw new Invalid(`ID ${after.id} のステップはリスト ${body.list_id} にありません`);
    const listId = after?.list_id ?? body.list_id ?? currentListFor(s, t, clock.iso()).id;
    if (!s.steps.lists.get(t.id, listId)) throw new NotFound("ステップのリストが見つかりません");
    const place = addPlaceOf(body.after, goal, s.steps.goalOf(listId)?.id ?? null);
    return s.steps.add(t.id, text, listId, place, goal);
  };

  return {
    /** 足す（goal なら完了条件の印を付けていちばん下に） */
    async add(project: Project, number: number, body: NewStepBody, actor: Actor): Promise<TaskStep> {
      const t = s.require(project, number);
      const step = tx(s.db, () => {
        const added = addRun(t, body);
        s.records.events.add(t.id, actor, { kind: "step_added", text: added.text });
        if (added.is_goal) s.records.events.add(t.id, actor, { kind: "step_goal", text: added.text });
        return added;
      });
      await s.afterTaskChange(project, t);
      return step;
    },
    async setText(project: Project, number: number, stepId: number, text: string, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const next = textOf(text);
      if (stepOf(t, stepId).text === next) return;
      s.steps.setText(stepId, next);
      s.records.events.add(t.id, actor, { kind: "step_edited", text: next });
      await s.afterTaskChange(project, t);
    },
    /** チェックを入れる・外す（誰がいつを残す。外すと消える） */
    async check(project: Project, number: number, stepId: number, checked: boolean, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const step = stepOf(t, stepId);
      if ((step.checked_at !== null) === checked) return;
      s.steps.check(stepId, checked ? actor : null);
      s.records.events.add(t.id, actor, { kind: "step_checked", text: step.text, checked });
      await s.afterTaskChange(project, t);
    },
    /** 完了条件の印をその行に付け替える（同じリストの前の印は外れる。並び・文・チェックは変えない） */
    async setGoal(project: Project, number: number, stepId: number, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const step = stepOf(t, stepId);
      if (step.is_goal) return;
      s.steps.setGoal(step.list_id, stepId);
      s.records.events.add(t.id, actor, { kind: "step_goal", text: step.text });
      await s.afterTaskChange(project, t);
    },
    /** 1 つのリストの中で並べ替える（ほかのリストの並びは変えない） */
    async reorder(project: Project, number: number, ids: readonly number[], actor: Actor): Promise<void> {
      const t = s.require(project, number);
      if (new Set(ids.map((id) => stepOf(t, id).list_id)).size > 1) throw new Invalid("並べ替えられるのは同じリストのステップだけです");
      const order = () => s.steps.list(t.id).map((step) => step.id).join(",");
      const before = order();
      s.steps.reorder(t.id, ids);
      if (order() === before) return;
      s.records.events.add(t.id, actor, { kind: "steps_reordered" });
      await s.afterTaskChange(project, t);
    },
    async remove(project: Project, number: number, stepId: number, actor: Actor): Promise<void> {
      const t = s.require(project, number);
      const step = stepOf(t, stepId);
      s.steps.remove(stepId);
      s.records.events.add(t.id, actor, { kind: "step_removed", text: step.text });
      await s.afterTaskChange(project, t);
    },
    /** 確かめで押された、ステップの書き換え・削除（人が押すので、どのリストのものも。もうないステップと、変わらない文は飛ばす） */
    async applyEdit(project: Project, number: number, remove: readonly number[], replace: readonly { id: number; text: string }[], actor: Actor): Promise<void> {
      const t = s.require(project, number);
      for (const r of replace) {
        const text = r.text.trim();
        const step = s.steps.get(t.id, r.id);
        if (!step || !text || step.text === text) continue;
        s.steps.setText(r.id, text);
        s.records.events.add(t.id, actor, { kind: "step_edited", text });
      }
      for (const id of remove) {
        const step = s.steps.get(t.id, id);
        if (!step) continue;
        s.steps.remove(id);
        s.records.events.add(t.id, actor, { kind: "step_removed", text: step.text });
      }
      await s.afterTaskChange(project, t);
    },
  };
}
