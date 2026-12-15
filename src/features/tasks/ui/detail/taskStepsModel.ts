// 1 件の画面のステップの欄の計算: いまの回の 2 つのリスト・たたんだ前の回・リストの見出し・各行のタイトルと詳細・並べ替え
import { stepProgress } from "@shared/tasks/flow";
import { countSteps, roundSummary, stepRounds, type StepKind, type StepRound } from "@shared/tasks/steps";
import type { TaskDetail, TaskStep } from "@shared/tasks/types";

/** ステップ欄のリスト名（画面の言葉: 実装ステップ・レビューの観点） */
export const STEP_LIST_TITLES: Record<StepKind, string> = {
  run: "実装ステップ",
  review: "レビューの観点",
};

export interface StepsView {
  current: StepRound<TaskStep>;
  /** 前の回（古い順。たたんで見せる） */
  past: { round: number; label: string; steps: StepRound<TaskStep> }[];
  /** いまの回の見出し（回が 1 つなら null = 出さない） */
  roundHead: string | null;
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

/** 欄に出す回（いまの回を詳しく、前の回は「1 回目（実行 5/5・レビュー 3/3）」の見出しでたたむ） */
export function stepsViewOf(detail: Pick<TaskDetail, "task" | "steps">): StepsView {
  const rounds = stepRounds(detail.steps, detail.task.round);
  const current = rounds.at(-1) ?? { round: detail.task.round, run: [], review: [] };
  const past = rounds.slice(0, -1).map((r) => ({ round: r.round, label: `${r.round} 回目（${roundSummary(r)}）`, steps: r }));
  const currentSummary = roundSummary(current);
  return { current, past, roundHead: rounds.length > 1 ? `${current.round} 回目${currentSummary ? `（${currentSummary}）` : ""}` : null };
}

/** リストの見出し（「実装ステップ 2/5」「レビューの観点 1/3」。ステップがなければ数を付けない） */
export function listHeadOf(kind: StepKind, steps: readonly TaskStep[]): string {
  const { checked, total } = countSteps(steps);
  const progress = stepProgress(checked, total);
  return progress ? `${STEP_LIST_TITLES[kind]} ${progress}` : STEP_LIST_TITLES[kind];
}

/** 1 つのリストの並べ替えを、タスクの全部のステップに当てる（ids のステップの場所に ids の順で入れ直し、ほかのリストの場所は変えない） */
export function reorderInList(steps: readonly TaskStep[], ids: readonly number[]): TaskStep[] {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const moved = ids.flatMap((id) => byId.get(id) ?? []);
  const inList = new Set(moved.map((s) => s.id));
  let next = 0;
  return steps.map((s) => (inList.has(s.id) ? (moved.at(next++) ?? s) : s));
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
