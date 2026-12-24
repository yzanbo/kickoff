// ステップのリストを DB に当てる（状態に入ったときのリスト・足す先のリスト）。決まりは stepListModel.ts
import { currentStepList, type TaskStepList } from "@shared/tasks/steps";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskRow } from "./db/tasks";
import type { TaskService } from "./service";
import { listOnEnter } from "./stepListModel";

/**
 * 状態 to に入ったときに、リストを作る・使い回す・確定する（状態を移すトランザクションの中で呼ぶ）。選んだリストは、作っても使い回しても、いまのリストにする
 * （used_at を進める。位置も先も指定せずに足す行・画面で開くリスト・進みが、いま作業するリストに合うように）。
 * 修正のリストは、作ったときと、チェックのないまま使い回すときに、直す指摘（☑ の付いた指摘。どれも未対応）を数え直す
 * （修正の状態へ入るときに付けた ☑ も数えるよう、☑ を付けたあとに呼ぶ。チェックがあれば、その数で作業を進めたので変えない）
 */
export function enterStepList(s: TaskService, t: TaskRow, to: TaskState, e: { from: TaskState; now: string }): void {
  const lists = s.steps.lists.list(t.id);
  const facts = lists.map((l) => ({ ...l, checked: s.steps.lists.hasChecked(l.id) }));
  const plan = listOnEnter(to, e.from, facts, s.reviews.latestCompletedReview(t.id, "impl")?.completed_at ?? null);
  if (plan === null) return;
  const choice = plan.list;
  const reused = "reuse" in choice ? facts.find((l) => l.id === choice.reuse) : undefined;
  let list: TaskStepList = reused ? s.steps.lists.use(reused.id, e.now) : s.steps.lists.create(t.id, "create" in choice ? choice.create : "impl", null, e.now);
  if (list.kind === "fix" && reused?.checked !== true) list = s.steps.lists.setFindingCount(list.id, s.reviews.checkedCount(t.id));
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

/**
 * 実装のリストを指定して足す先（最後に使った実装のリスト。なければ作る）。ほかのリストがあるのに作るときは、使い始めた時刻をどのリストより前にする
 * （いまのリストは最後に使い始めたもので決まるので、人が「実装」の欄に 1 行足しただけで、作業中の修正のリストから替わらないように。
 * タスクを作った時刻は、控えから戻したタスクではリストより新しいので使えない）
 */
export function implListFor(s: TaskService, t: TaskRow, now: string): TaskStepList {
  const lists = s.steps.lists.list(t.id);
  const impl = currentStepList(lists.filter((l) => l.kind === "impl"));
  if (impl) return impl;
  const oldest = Math.min(...lists.map((l) => Date.parse(l.used_at)));
  return s.steps.lists.create(t.id, "impl", null, now, lists.length > 0 ? new Date(oldest - 1).toISOString() : now);
}
