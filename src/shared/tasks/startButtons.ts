// 1 件の画面の頼むボタン（状態ごとに見出しの横に並ぶボタンと、確認の状態の「レビュー指摘」の欄の直すボタン）: 名前・送る文の頼み方・押したときに移す先・
// ポップオーバーの見出し。コア（押したボタンがいまの状態にあるか・どこへ移すか）と画面（ボタン・ポップオーバー）で同じ表を読む
import { TASK_STATE_LABELS, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { TASK_PROMPT_KIND_LABELS, type TaskPromptKind } from "./prompts";
import { isStepWritingState } from "./steps";

/** 頼むボタン 1 つ（kind = 送る文の頼み方・moveTo = 押したときに移す先（送信待ちに入れたときも。移さなければ null）・title = ポップオーバーの見出し） */
export interface StartButton {
  label: string;
  kind: TaskPromptKind;
  moveTo: TaskState | null;
  title: string;
}

const button = (kind: TaskPromptKind, moveTo: TaskState | null, title: string, label: string = TASK_PROMPT_KIND_LABELS[kind]): StartButton => ({ label, kind, moveTo, title });

/** ［続ける］（AI が作業する状態で、その作業を始めたときの文で頼み直す。もうその状態にいるので移さない） */
const keepOn = (kind: TaskPromptKind, title: string): StartButton => button(kind, null, title, "続ける");

// 名前が同じボタンは、どの状態に出ても同じ動きにする（同じ頼み方・同じ移す先）
const ASK_DESIGN = button("design", "design_writing", "設計を頼む");
const EXECUTE = button("execute", "impl_step_writing", "タスクを実行する");
const ASK_REVIEW = button("review", "impl_reviewing", "実装後レビューを頼む");

/**
 * 見出しの横に並ぶボタン（状態ごと。仕様レビュー修正済みは 3 つ）。ステップ作成の状態には出さない（AI がステップを書いて、自分で次へ進むため）。
 * レビュー確認の状態は直すボタン（FIX_BUTTONS）だけ、完了確認・完了・取消には出さない（完了確認のボタンは片付けの知らせにある）
 */
const HEAD_BUTTONS: Record<TaskState, readonly StartButton[]> = {
  spec_writing: [button("spec_review", "spec_reviewing", "仕様レビューを始める")],
  spec_reviewing: [keepOn("spec_review", "仕様レビューを続ける")],
  spec_review_checking: [],
  spec_review_fixing: [keepOn("spec_fix", "仕様の修正を続ける")],
  spec_review_fixed: [button("spec_review", "spec_reviewing", "仕様を再レビューする", "再レビュー"), ASK_DESIGN, EXECUTE],
  design_writing: [keepOn("design", "設計を続ける")],
  design_checking: [EXECUTE],
  impl_waiting: [ASK_DESIGN, EXECUTE],
  impl_step_writing: [],
  implementing: [keepOn("continue", "実装を続ける")],
  impl_review_waiting: [ASK_REVIEW],
  impl_reviewing: [keepOn("review", "実装後レビューを続ける")],
  impl_review_checking: [],
  impl_review_fix_step_writing: [],
  impl_review_fixing: [keepOn("continue", "実装後レビュー指摘の修正を続ける")],
  impl_review_fixed: [ASK_REVIEW],
  done_checking: [],
  done: [],
  cancelled: [],
};

/** 直すボタン（確認の状態だけ。直す範囲の ☑ の付いた指摘を直す。［仕様修正開始］は仕様側、［実装後レビュー指摘を直す］は両方の側） */
const FIX_BUTTONS: Record<TaskState, StartButton | null> = {
  spec_writing: null,
  spec_reviewing: null,
  spec_review_checking: button("spec_fix", "spec_review_fixing", "仕様の修正を始める"),
  spec_review_fixing: null,
  spec_review_fixed: null,
  design_writing: null,
  design_checking: null,
  impl_waiting: null,
  impl_step_writing: null,
  implementing: null,
  impl_review_waiting: null,
  impl_reviewing: null,
  impl_review_checking: button("review_fix", "impl_review_fix_step_writing", "実装後レビュー指摘を直す"),
  impl_review_fix_step_writing: null,
  impl_review_fixing: null,
  impl_review_fixed: null,
  done_checking: null,
  done: null,
  cancelled: null,
};

/** 見出しの横に並ぶボタン（ない状態は空） */
export const startButtonsOf = (state: TaskState): readonly StartButton[] => HEAD_BUTTONS[state];

/** 直すボタン（確認の状態でなければ null） */
export const fixButtonOf = (state: TaskState): StartButton | null => FIX_BUTTONS[state];

/**
 * 押したボタン（その状態の、その頼み方のボタン。どの状態にも同じ頼み方のボタンは 1 つまで）。null ならいまの状態では頼めない
 * （画面の古い状態で押したときに、別の作業を始めないため）
 */
export function startButtonOf(state: TaskState, kind: TaskPromptKind): StartButton | null {
  const fix = fixButtonOf(state);
  return fix?.kind === kind ? fix : (HEAD_BUTTONS[state].find((b) => b.kind === kind) ?? null);
}

/**
 * その状態の、その頼み方のボタンで移す先（AI への文で、チャットで頼まれたときの移す先をボタンとそろえる）。移すボタンがなければ表が食い違っているので投げる
 * （AI への文はどれもテストで作るので、出す前に見つかる）
 */
export function askMoveTo(state: TaskState, kind: TaskPromptKind): TaskState {
  const to = startButtonOf(state, kind)?.moveTo ?? null;
  if (to === null) throw new Error(`${state} に ${kind} の移すボタンがありません`);
  return to;
}

/** 頼み方を送るボタンの組（同じ名前・同じ移す先のボタンの状態をまとめる。fix = 直すボタン） */
interface ButtonUse {
  label: string;
  moveTo: TaskState | null;
  fix: boolean;
  states: TaskState[];
}

/**
 * その頼み方を送るボタンの説明（⚙ の「タスクの頼み方」の欄の下。どの状態のどのボタンで送るかと、押したときに移す先）。ボタンの表から作る
 * （画面に写すと、ボタンや移す先を変えたときに古い説明が残るため）。並びは状態の流れの順で、移すボタン・［続ける］の順
 */
export function promptKindUsageText(kind: TaskPromptKind): string {
  const uses = new Map<string, ButtonUse>();
  for (const state of TASK_STATES) {
    const fix = FIX_BUTTONS[state];
    for (const b of [...HEAD_BUTTONS[state], ...(fix === null ? [] : [fix])]) {
      if (b.kind !== kind) continue;
      const key = `${b.label}:${b.moveTo}:${b === fix}`;
      const use = uses.get(key) ?? { label: b.label, moveTo: b.moveTo, fix: b === fix, states: [] };
      use.states.push(state);
      uses.set(key, use);
    }
  }
  const textOf = (u: ButtonUse): string => `${u.states.map((s) => TASK_STATE_LABELS[s]).join("・")}${u.fix ? "で ☑ を付けた指摘" : "のタスク"}の［${u.label}］`;
  const all = [...uses.values()];
  const moveTo = [...new Set(all.flatMap((u) => (u.moveTo === null ? [] : [u.moveTo])))];
  const sends = [all.filter((u) => u.moveTo !== null), all.filter((u) => u.moveTo === null)].map((list) => list.map(textOf).join("・")).filter((t) => t !== "");
  const after = moveTo.length === 0 ? "" : `（押すとタスクは${moveTo.map((s) => TASK_STATE_LABELS[s]).join("・")}に移ります）`;
  return `${sends.join("と、")}で送る文です${after}。`;
}

/** その頼み方が、その状態の直すボタンか（直すボタンは ☑ が 0 件なら断り、移してからチャットを始める） */
export const isFixButton = (state: TaskState, kind: TaskPromptKind): boolean => fixButtonOf(state)?.kind === kind;

/** 文書だけを読み書きする頼み方（仕様側と設計。仕様書と設計書しか書かないので、作業場所を選ばず、新しいチャットは本体で始める。頼む先に子・孫のチャットも並べない） */
export const isDocsPromptKind = (kind: TaskPromptKind): boolean => kind === "spec_review" || kind === "spec_fix" || kind === "design";

/**
 * 頼んだチャットの作業場所を、実装の作業場所として記録する頼み方（実行する・実装後レビュー指摘を直すと、実装中・実装後レビュー修正中の［続ける］）。
 * 仕様側と設計は文書だけを読み書きし、実装後レビューは実装した作業場所のチャットで頼むので書き換えない
 */
export const recordsImplWorkplace = (kind: TaskPromptKind): boolean => kind === "execute" || kind === "review_fix" || kind === "continue";

/** 「ステップを書いたら止まる」のチェックを出すボタン（移す先がステップ作成の状態: ［実行する］・［実装後レビュー指摘を直す］） */
export const canStopAfterSteps = (b: Pick<StartButton, "moveTo">): boolean => b.moveTo !== null && isStepWritingState(b.moveTo);

/** 「ステップを書いたら止まる」をオンにしたときに、頼む文の最後に足す文（AI が次の状態へ進まずに、人がステップを確かめられるように） */
export const STEP_STOP_TEXT =
  "今回は、ステップを書いたら状態を移さずにそこで止まり（実装や修正には進みません）、「ステップを書いたので確かめてください」と伝えてください。続けるときはチャットで頼みます。";

/** 送る文（「ステップを書いたら止まる」がオンなら、頼む文の最後に止まる文を足す。頼む文の欄は書き換えない） */
export const withStepStop = (text: string, stop: boolean): string => (stop ? `${text.trimEnd()}\n\n${STEP_STOP_TEXT}` : text);
