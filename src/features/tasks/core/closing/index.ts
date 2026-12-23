// 片付けの組み立て（計画・手順・知らせを閉じる）。1 件の画面の中身を添えて返す
import type { Project } from "@shared/projects/types";
import type { ClosingBody, ClosingOutcome, ClosingPlan } from "@shared/tasks/closing";
import { NO_CLOSING_MARK, showsMarkedNotice } from "./closingModel";
import { createClosingPlans, type ClosingPlanDeps } from "./plan";
import { createClosingRun, type ClosingRunDeps } from "./run";

export type { TaskWorktreesSource } from "./source";
export type TaskClosings = ReturnType<typeof createTaskClosings>;

export function createTaskClosings(d: Omit<ClosingRunDeps, "plans" | "chats" | "runner"> & Pick<ClosingPlanDeps, "projectOf"> & { chats: ClosingRunDeps["chats"] & ClosingPlanDeps["chats"]; runner: ClosingRunDeps["runner"] & ClosingPlanDeps["runner"] }) {
  const s = d.service;
  const plans = createClosingPlans(d);
  const run = createClosingRun({ ...d, plans });
  return {
    /** 何が残っているか（deleting = 消すと選んでいるブランチ。まとめて数えないと、取り直したときに、片付ける直前の確かめと数が食い違う） */
    planOf: (project: Project, number: number, deleting: readonly string[]): Promise<ClosingPlan> => plans.planOf(project, s.require(project, number), deleting),
    /** 選んだものを片付ける（最後まで待って答える） */
    async close(project: Project, number: number, body: ClosingBody): Promise<ClosingOutcome> {
      const done = await run(project, number, body);
      return done.kind === "changed" ? done : { ...done, task: await s.detail(project, number) };
    },
    /** × で閉じる（知らせの印を消すだけ。片付けている途中は断り、× のない完了確認と、出ていないときは何もしない） */
    dismiss(project: Project, number: number): void {
      const t = s.require(project, number);
      s.closing.refuse(t.id);
      if (!showsMarkedNotice(t)) return;
      s.tasks.update(t.id, NO_CLOSING_MARK);
      s.changed(project, t.number);
    },
  };
}
