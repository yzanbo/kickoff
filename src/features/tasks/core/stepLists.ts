// ステップのリストを DB に当てる（状態に入ったときのリスト・足す先のリスト）。決まりは stepListModel.ts
import { currentStepList, type TaskStepList } from "@shared/tasks/steps";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";
import { listOnEnter } from "./stepListModel";

/**
 * 状態 to に入ったときに、リストを作る・使い回す・確定する（状態を移すトランザクションの中で呼ぶ）。選んだリストは、作っても使い回しても、いまのリストにする
 * （used_at を進める。位置も先も指定せずに足す行・画面で開くリスト・進みが、いま作業するリストに合うように）。
 * 直しのリストは、作ったときと、チェックのないまま使い回すときに、直す指摘（修正対象の印が付いた未対応の指摘）を数え直す
 * （修正中に入るときに付けた印も数えるよう、印を付けたあとに呼ぶ。チェックがあれば、その数で作業を進めたので変えない）
 */
export function enterStepList(s: TaskService, t: TaskRow, to: TaskState, e: { from: TaskState; now: string }): void {
  const lists = s.steps.lists.list(t.id);
  const facts = lists.map((l) => ({ ...l, checked: s.steps.lists.hasChecked(l.id) }));
  const plan = listOnEnter(to, e.from, facts, s.reviews.latestCompletedReview(t.id, "impl")?.completed_at ?? null);
  if (plan === null) return;
  const choice = plan.list;
  const reused = "reuse" in choice ? facts.find((l) => l.id === choice.reuse) : undefined;
  let list: TaskStepList = reused ? s.steps.lists.use(reused.id, e.now) : s.steps.lists.create(t.id, "create" in choice ? choice.create : "impl", null, e.now);
  if (list.kind === "fix" && reused?.checked !== true) {
    const counts = s.reviews.findingSummaryOf(t.id);
    list = s.steps.lists.setFindingCount(list.id, counts.selectedTotal - counts.selectedDone);
  }
  if (!plan.confirm) return;
  if (list.confirmed_at === null) s.steps.lists.confirm(list.id, e.now);
  s.steps.markBottomGoal(list.id);
}

/**
 * 位置も先も指定せずに足すリスト（いまのリスト = 最後に使い始めたもの）。リストが 1 つもなければ「実装 1」（確定前）を作る
 * （仕様作成のあいだに AI・人が下書きを書けるように。実装ステップ作成に入ると、チェックがないので、このリストを使い回す）
 */
export function currentListFor(s: TaskService, t: TaskRow, now: string): TaskStepList {
  return currentStepList(s.steps.lists.list(t.id)) ?? s.steps.lists.create(t.id, "impl", null, now);
}
