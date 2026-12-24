// 1 件の画面のステップのリスト（実装 N・修正 N）と行の計算: 見出しの進み・各行のタイトルと詳細・並べ替え。どの欄にどのリストを並べるかは sections/stepSectionModel.ts
import { stepProgress } from "@shared/tasks/flow";
import { countSteps, stepListTitle, type StepListKind, type TaskStepList } from "@shared/tasks/steps";
import type { TaskStep } from "@shared/tasks/types";
import { listDraftTarget, type StepDraftTarget } from "./addDrafts";

/** 欄の 1 つのリスト */
export interface StepListView {
  /** 開閉・ドラッグ・描き分けの鍵（リストは「list-ID」・まだリストがなければ「new」） */
  key: string;
  /** 見出し（「実装 2　3/5」「修正 1（指摘 3 件）　1/2」。ステップがなければ数を付けない） */
  head: string;
  steps: TaskStep[];
  /** いまのリスト（色で示す） */
  current: boolean;
  /** 初めて見るときに開くか */
  defaultOpen: boolean;
  /** 下の欄から足す先 */
  target: StepDraftTarget;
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
const LIST_TEXTS: Record<StepListKind, StepListTexts> = {
  impl: { empty: `やる順に区切りを書きます。${GOAL_NOTE}`, add: "＋ 実装ステップを足す（Enter）", addLabel: "実装ステップを足す" },
  fix: { empty: `直す指摘を、やる順の区切りにして書きます。${GOAL_NOTE}`, add: "＋ 修正ステップを足す（Enter）", addLabel: "修正ステップを足す" },
};

/** 見出し（名前と、ステップがあれば進みを全角の空白で続ける） */
const headOf = (name: string, steps: readonly TaskStep[]): string => {
  const { checked, total } = countSteps(steps);
  const progress = stepProgress(checked, total);
  return progress ? `${name}　${progress}` : name;
};

/** リスト 1 つの見せ方（current = いまのリスト。色で示す） */
export const listViewOf = (list: TaskStepList, steps: TaskStep[], { current, defaultOpen }: { current: boolean; defaultOpen: boolean }): StepListView => ({
  key: `list-${list.id}`,
  head: headOf(stepListTitle(list), steps),
  steps,
  current,
  defaultOpen,
  target: listDraftTarget(list.id),
  texts: LIST_TEXTS[list.kind],
});

/** 実装のリストがまだないときの空のリスト（下の欄から足すと「実装 1」ができる） */
export const unlistedStepsView = ({ head = "実装 1", current = true }: { head?: string; current?: boolean } = {}): StepListView => ({
  key: "new",
  head,
  steps: [],
  current,
  defaultOpen: true,
  target: "current",
  texts: { ...LIST_TEXTS.impl, empty: "「実行する」を押すと、AI がここにステップを書きます。" },
});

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

/** 1 つのリストの並べ替えを、タスクの全部のステップに当てる（ids には、畳んで見えない済んだステップも含める。ids のステップの場所に ids の順で入れ直し、ほかのリストの場所は変えない） */
export function reorderInList(steps: readonly TaskStep[], ids: readonly number[]): TaskStep[] {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const moved = ids.flatMap((id) => byId.get(id) ?? []);
  const inList = new Set(moved.map((s) => s.id));
  let next = 0;
  return steps.map((s) => (inList.has(s.id) ? (moved.at(next++) ?? s) : s));
}

/** 文を直している行（done = 直し始めたときに済んでいたか） */
export interface StepEditing {
  id: number;
  done: boolean;
}

/** 済んだステップ（1 行に畳む）と残りに分ける。文を直している行は、チェックが変わっても直し終えるまで元の側に置く（移ると、直しかけの欄が作り直されて文が消えるため） */
export function splitDoneSteps(steps: readonly TaskStep[], editing: StepEditing | null): { done: TaskStep[]; left: TaskStep[] } {
  const isDone = (s: TaskStep) => (s.id === editing?.id ? editing.done : s.checked_at !== null);
  return { done: steps.filter(isDone), left: steps.filter((s) => !isDone(s)) };
}

/** 完了条件の印をその行へ移す（同じリストの前の印は外す。応答を待たずに見せるため） */
export function moveGoalTo(steps: readonly TaskStep[], step: Pick<TaskStep, "id" | "list_id">): TaskStep[] {
  return steps.map((s) => (s.list_id !== step.list_id ? s : { ...s, is_goal: s.id === step.id }));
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
