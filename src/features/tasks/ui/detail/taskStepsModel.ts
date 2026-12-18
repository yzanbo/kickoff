// 1 件の画面のステップの欄の計算: リスト（実装 N・直し N）を作った順に並べ、いまのリストを示す・回ごとのレビューの観点・見出しの進み・
// 各行のタイトルと詳細・並べ替え
import { stepProgress } from "@shared/tasks/flow";
import { countSteps, currentStepList, progressKindOf, reviewStepsIn, stepListTitle, stepsOfList, type StepListKind, type TaskStepList } from "@shared/tasks/steps";
import type { TaskDetail, TaskStep } from "@shared/tasks/types";
import { listDraftTarget, type StepDraftTarget } from "./stepDrafts";

/** 欄の 1 つのリスト（リストの行・レビューの観点のどちらも同じ形で描く） */
export interface StepListView {
  /** 開閉・ドラッグ・描き分けの鍵（リストは「list-ID」・レビューの観点は「review-回」・まだリストがなければ「new」） */
  key: string;
  /** 見出し（「実装 2　3/5」「直し 1（指摘 3 件）　1/2」。ステップがなければ数を付けない） */
  head: string;
  steps: TaskStep[];
  /** いまのリスト（初めは開いて色で示す。ほかは閉じておく） */
  current: boolean;
  /** 初めて見るときに開くか */
  defaultOpen: boolean;
  /** 下の欄から足す先 */
  target: StepDraftTarget;
  /** 完了条件の印を付けられるリストか（レビューの観点には付かない） */
  hasGoal: boolean;
  /** 空のときの説明と、足す欄の文 */
  texts: StepListTexts;
}

export interface StepListTexts {
  empty: string;
  add: string;
  addLabel: string;
}

const GOAL_NOTE = "終えたと言える行を完了条件にします（行にマウスを載せると出る［完了条件にする］）。";

/** リストの種類ごとの、空のときの説明と足す欄の文（完了条件は位置ではなく、行に付けたもので決まる） */
const LIST_TEXTS: Record<StepListKind | "review", StepListTexts> = {
  impl: { empty: `やる順に区切りを書きます。${GOAL_NOTE}`, add: "＋ 実装ステップを足す（Enter）", addLabel: "実装ステップを足す" },
  fix: { empty: `直す指摘を、やる順の区切りにして書きます。${GOAL_NOTE}`, add: "＋ 直しのステップを足す（Enter）", addLabel: "直しのステップを足す" },
  review: { empty: "実装後レビュー中に AI が、このタスクで見る観点を書きます。", add: "＋ レビューの観点を足す（Enter）", addLabel: "レビューの観点を足す" },
};

export interface StepsView {
  /** リスト（作った順）と、回ごとのレビューの観点（いまの回は空でも出す） */
  lists: StepListView[];
  /** 欄の見出しの進み（実装後レビュー中はいまの回のレビューの観点、ほかはいまのリスト） */
  progress: { checked: number; total: number };
}

/** 見出し（名前と、ステップがあれば進みを全角の空白で続ける） */
const headOf = (name: string, steps: readonly TaskStep[]): string => {
  const { checked, total } = countSteps(steps);
  const progress = stepProgress(checked, total);
  return progress ? `${name}　${progress}` : name;
};

const listViewOf = (list: TaskStepList, steps: TaskStep[], current: boolean): StepListView => ({
  key: `list-${list.id}`,
  head: headOf(stepListTitle(list), steps),
  steps,
  current,
  defaultOpen: current,
  target: listDraftTarget(list.id),
  hasGoal: true,
  texts: LIST_TEXTS[list.kind],
});

/**
 * 欄に出すリスト。リストは作った順で、いまのリスト（いちばん新しく作ったもの）だけを開く。まだリストがなければ、足すと「実装 1」ができる空のリストを出す。
 * レビューの観点は回ごとに後ろへ並べ、いまの回は空でも出して開く（前の回は観点があるときだけ、閉じて出す）
 */
export function stepsViewOf(detail: Pick<TaskDetail, "task" | "step_lists" | "steps">): StepsView {
  const { round, state } = detail.task;
  const current = currentStepList(detail.step_lists);
  const lists = detail.step_lists.map((l) => listViewOf(l, stepsOfList(detail.steps, l.id), l.id === current?.id));
  if (current === null) {
    lists.push({ key: "new", head: "実装 1", steps: [], current: true, defaultOpen: true, target: "current", hasGoal: true, texts: LIST_TEXTS.impl });
  }
  const rounds = [...new Set([...detail.steps.filter((s) => s.kind === "review" && s.list_id === null).map((s) => s.round), round])].sort((a, b) => a - b);
  for (const r of rounds) {
    const steps = reviewStepsIn(detail.steps, r);
    if (r !== round && steps.length === 0) continue;
    const name = round > 1 ? `レビューの観点（${r} 回目）` : "レビューの観点";
    lists.push({ key: `review-${r}`, head: headOf(name, steps), steps, current: false, defaultOpen: r === round, target: "review", hasGoal: false, texts: LIST_TEXTS.review });
  }
  const counted = progressKindOf(state) === "review" ? reviewStepsIn(detail.steps, round) : current ? stepsOfList(detail.steps, current.id) : [];
  return { lists, progress: countSteps(counted) };
}

/** ステップ 1 行の表示（1 行なら全文をタイトル、複数行なら先頭行をタイトル・残りを詳細。詳細かチェック記録があるとき開閉を出す） */
export interface StepRowDisplay {
  title: string;
  body: string | null;
  hasDetails: boolean;
}

export function stepDisplayOf(step: Pick<TaskStep, "text" | "checked_at">): StepRowDisplay {
  const nl = step.text.indexOf("\n");
  if (nl < 0) return { title: step.text, body: null, hasDetails: step.checked_at !== null };
  const title = step.text.slice(0, nl).trim() || step.text.trim();
  const rest = step.text.slice(nl + 1).trim();
  return { title, body: rest || null, hasDetails: rest !== "" || step.checked_at !== null };
}

/** 1 つのリストの並べ替えを、タスクの全部のステップに当てる（ids のステップの場所に ids の順で入れ直し、ほかのリストの場所は変えない） */
export function reorderInList(steps: readonly TaskStep[], ids: readonly number[]): TaskStep[] {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const moved = ids.flatMap((id) => byId.get(id) ?? []);
  const inList = new Set(moved.map((s) => s.id));
  let next = 0;
  return steps.map((s) => (inList.has(s.id) ? (moved.at(next++) ?? s) : s));
}

/** 完了条件の印をその行へ移す（同じリストの前の印は外す。応答を待たずに見せるため） */
export function moveGoalTo(steps: readonly TaskStep[], step: Pick<TaskStep, "id" | "list_id">): TaskStep[] {
  return steps.map((s) => (s.list_id !== step.list_id || s.list_id === null ? s : { ...s, is_goal: s.id === step.id }));
}

/** 複数行ステップ編集欄の行数（1 行〜最大 6 行） */
export function stepEditorRows(text: string): number {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").length;
  return Math.min(6, Math.max(1, lines));
}

/** 編集後のステップ文を返す。空または元の文と同じときは null（複数行の改行は保つ） */
export function editedStepText(value: string, initial: string): string | null {
  const next = value.replace(/\r\n?/g, "\n").trim();
  if (!next || next === initial.replace(/\r\n?/g, "\n").trim()) return null;
  return next;
}
