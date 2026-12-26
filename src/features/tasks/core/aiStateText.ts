// 状態ごとに AI へ伝える、次にすることの 1 行と使い方の行（指示に添えるタスクの文脈の終わりと read_task に出す。純粋な関数）。
// edit_task の state に渡す値が分かるよう、状態の名前に id を添える。状態の名前・作業を終えたときの移す先・チャットで頼まれて移す先は、
// 表（TASK_STATE_LABELS・nextStateOf・同じことをするボタンの移す先 startButtons.ts）から引く（文に写すと、流れを変えたときに古いまま残るため）
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { openWaitsOf } from "@shared/chat/chatWaits";
import { nextStateOf, taskStateRef as stateRef, workFinishOf, type FinishCounts, type FinishPart } from "@shared/tasks/flow";
import { REVIEW_DIRS } from "@shared/tasks/names";
import { askBeforeStart, DESIGN_FINISHED_CHECK, DESIGN_RULES, FIX_WITH_DESIGN, FOLLOW_DESIGN, IMPL_REVIEW_FOCUS, REVIEW_WITH_DESIGN, reviewFileRule, SPEC_FILES, SPEC_WRITING_PLACE, WAITS_ASK_EXCEPTION, WAITS_WHEN } from "@shared/tasks/promptRules";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import { REVIEW_SIDE_LABELS, reviewCheckingStateOf, reviewFallbackBackOf, type ReviewSide } from "@shared/tasks/reviews";
import { askMoveTo, fixButtonOf } from "@shared/tasks/startButtons";
import { isStepWritingState } from "@shared/tasks/steps";
import type { TaskSummary } from "@shared/tasks/types";
import { isBeforeImpl, startWaitsQuestion } from "@shared/tasks/waits";

/** チャットで頼まれたときに移す先の名前と id（その状態の、同じことをするボタンの移す先） */
export const askRef = (state: TaskState, kind: TaskPromptKind): string => stateRef(askMoveTo(state, kind));

/** 完了にするよう頼まれたときの移す先（人が結果を確かめる前なので、AI は完了確認で止まる） */
export const DONE_BY_USER = `完了にするよう頼まれたら、edit_task の state で${stateRef("done_checking")}にしてください（完了にするのは、利用者が結果を確かめて 1 件の画面で行う）。`;
/** AI が完了へ移そうとしたときの断り */
export const AI_DONE_REFUSED = `完了にできるのは利用者だけです。${DONE_BY_USER}`;

/** 作業を終えたときに移す先の名前と id（次の状態の表から引く。次のない状態は表が食い違っているので投げる） */
export function nextRef(state: TaskState): string {
  const next = nextStateOf(state);
  if (next === null) throw new Error(`${state} には次の状態がありません`);
  return stateRef(next);
}

/**
 * レビュー中の次にすること（観点を書いて見る・指摘を登録する・ファイルにまとめる・終えたら確認へ）。観点を書くなどの作業の書き込みで回が始まり、
 * 確認へ移すと回を終えて件数を固める。ほかの状態へ移すとレビューを中断して戻してから移す。back は中断して戻る先（入る前の状態）で、
 * 「レビューをやめて」と頼まれたときに移す先を AI が知るために添える（確認から入り直したレビューは、確認へ移すと終えるので添えない）
 */
function reviewingHint(side: ReviewSide, back: TaskState): string {
  const part = side === "impl" ? "。part でコード（code）と仕様（spec）に分ける" : "";
  const focus = side === "impl" ? IMPL_REVIEW_FOCUS : REVIEW_WITH_DESIGN;
  const checking = reviewCheckingStateOf(side);
  const stop = back === checking ? "" : `やめるよう頼まれたら、入る前の${stateRef(back)}にします（レビューを中断して戻し、回は続きのために残る）。`;
  return [
    `- ${REVIEW_SIDE_LABELS[side]}中です。始めにレビューの観点を書き（edit_task の write_viewpoints${part}。書くとレビューの回が始まる）、1 つ見たら check_step の viewpoint_id でチェックを入れます。${focus}`,
    "見つけた問題は edit_task の add_finding で登録します。指摘ごとにチップを選び、AI が決めて直してよいものは「AI に任せてよい」（☑ が付く）、人に聞きたいものは「人の判断が要る」（needs_human: true と、問い question・選択肢 options（おすすめに recommended）・「直さない」の理由 skip_reason）にします。",
    "修正済みの指摘に同じ問題が残っていれば edit_task の update_finding（finding_status: open）で再指摘し、チップを付け直します。見送りの指摘を未対応に戻すときは、いつも「人の判断が要る」にして、前に直さないと決めたことに触れた問いと選択肢を添えます。",
    `最初から見直すときは edit_task の new_review で新しい回にします。必要に応じて${reviewFileRule(side)}にもまとめ、要点をチャットにも答えてください。`,
    `指摘がなくても、終えたら edit_task の state で${stateRef(checking)}にしてください（聞かずに移す。ほかの状態へ移すと、レビューを中断して入る前の状態へ戻してから移します）。`,
    stop,
  ].join("");
}

/** 作業を終えたら次へ移す文（AI の番の状態の「次へ」。次へのない状態は空） */
function finishHint(state: TaskState): string {
  return nextStateOf(state) === null ? "" : `作業を終えたら、edit_task の state で${nextRef(state)}にしてください（聞かずに移す）。`;
}

/**
 * 作業の書き込み（check_step のステップ・update_finding の指摘）のあとに添える文（その状態の作業の済み具合で touched を見るときだけ。ほかは空）。
 * 全部済んだら（workFinishOf。「次にやること」の枠と同じ決まり）次へ移すよう案内し、済んでいなければ書き込んだもののほかに残っているものを添える
 * （実装後レビュー修正中に、ステップだけ・☑ だけが済んだところで次へ移さないため）
 */
export function workWriteHint(t: FinishCounts, touched: FinishPart): string {
  const work = workFinishOf(t);
  if (work === null || !work.counts.some((c) => c.part === touched)) return "";
  if (work.finished !== null) return `${work.finished.text}。${finishHint(t.state)}`;
  const left = work.counts.filter((c) => c.part !== touched && c.done < c.total).map((c) => `${c.name}（${c.done}/${c.total}）`);
  return left.length === 0 ? "" : `まだ済んでいないもの: ${left.join("・")}。`;
}

/**
 * ステップ作成の状態で、書けたら自分で次へ進める文（ステップの確かめを待たずに実装・修正まで進めるため。止まるのは人がはっきり頼んだときだけで、
 * 続けるときは人がチャットで「進めて」と言う）。ステップ作成でない状態は空
 */
export function stepWritingNext(state: TaskState): string {
  if (!isStepWritingState(state) || nextStateOf(state) === null) return "";
  return `書けたら、聞かずに edit_task の state で${nextRef(state)}にして、そのまま進めてください（止まるよう頼まれたときだけ、この状態のまま「ステップを書いたので確かめてください」と伝えて止まり、「進めて」と言われたら移す）。`;
}

/** 直す指摘の決まり（修正の状態で添える。答えのない「人の判断が要る」指摘は、聞かずに直さない） */
const FIX_RULE =
  "☑ の付いた指摘だけを、答えがあればその答えに従って直し、1 件直すたびに edit_task の update_finding（finding_status: fixed、note に修正内容）で修正済みにしてください。☑ の付いた「人の判断が要る」指摘に答えがなければ、直し始める前にチャットで聞き、edit_task の answer_finding で答えを書いてください。「そのほか」の答えが直さない意味なら、note を付けずに update_finding の wont_fix で見送りにします（その答えの文が理由になる）。";

/**
 * 確認の状態の 1 行（直す範囲に未対応がなければ「指摘なし」のバッジが出ている。AI は先へ進めず、利用者が進めるのを待つ）。
 * チャットで直すよう頼まれたときは、直すボタンと同じ状態へ移す（実装後レビューは修正ステップ作成を通り、新しい「修正 N」と作業場所の記録をボタンとそろえる）
 */
function checkingHint(state: TaskState, scopeOpen: number, then: TaskState): string {
  const fixTo = fixButtonOf(state)?.moveTo ?? null;
  const fix = fixTo === null ? "" : `直すよう頼まれたら edit_task の state で${stateRef(fixTo)}にしてから始めます（「この指摘だけ直して」なら先に select_findings で ☑ を付け直す）。`;
  if (scopeOpen > 0) return `- ${TASK_STATE_LABELS[state]}です（利用者がレビュー指摘を読み、☑ で直すものを選んで直すか、見送るか、先へ進めるかを決めます）。${fix}`;
  return `- ${TASK_STATE_LABELS[state]}です。直す範囲に未対応の指摘はありません（指摘なし）。自分では先へ進めず、チャットで頼まれたら edit_task の state で${stateRef(then)}にしてください。`;
}

/** 設計を頼まれたときに移す先（［設計を頼む］のない状態でもチャットで頼めるので、いつも実装待ちのボタンから引く） */
const DESIGN_REF = askRef("impl_waiting", "design");
const ASK_DESIGN = `設計を頼まれたら edit_task の state で${DESIGN_REF}にしてから始めてください。`;

/** 仕様作成で、チャットで頼まれたときに移す先（仕様レビューと、実装待ちなどほかの状態。確かめは出さない） */
const SPEC_WRITING_MOVES = `仕様レビューを頼まれたら edit_task の state で${askRef("spec_writing", "spec_review")}にしてから始め、${TASK_STATE_LABELS.impl_waiting}などほかの状態へも、チャットで頼まれたら聞かずに移してください（確かめは出さない）。${ASK_DESIGN}`;

/** 案内に使うタスクの中身 */
type HintTask = Pick<
  TaskSummary,
  "state" | "review_completed_count" | "review_back_state" | "steps_total" | "steps_checked" | "fix_selected_total" | "fix_selected_done" | "fix_scope_open_count"
>;

/** 次にすることの 1 行。実装を始める前で、済んでいない完了待ちがあれば、始める前に聞く決まりを終わりに足す */
export function nextStepHint(t: HintTask & Pick<TaskSummary, "waits">): string {
  const question = isBeforeImpl(t.state) ? startWaitsQuestion(openWaitsOf(t), "chat") : null;
  return `${stateHint(t)}${question === null ? "" : askBeforeStart(question)}`;
}

/** 状態ごとに、次にすることの 1 行 */
function stateHint(t: HintTask): string {
  // 作業が全部済んだら、どの状態でも次へ移すよう案内する（「次にやること」の枠と同じ決まり）
  const finished = workFinishOf(t)?.finished ?? null;
  if (finished !== null) return `- ${finished.text}。${finishHint(t.state)}`;
  switch (t.state) {
    case "spec_writing":
      return t.review_completed_count > 0
        ? `- ${TASK_STATE_LABELS[t.state]}のタスクです（レビューを終えたあと）。いちばん新しいレビューのファイル（タスクのフォルダの「${REVIEW_DIRS.spec}」か「${REVIEW_DIRS.impl}」フォルダの中の、回の番号の大きいもの）の指摘をもとに、利用者と仕様を考えてください。${SPEC_WRITING_PLACE}${SPEC_WRITING_MOVES}`
        : `- ${TASK_STATE_LABELS[t.state]}のタスクです（利用者と仕様を考えます）。${SPEC_WRITING_PLACE}${SPEC_WRITING_MOVES}`;
    case "spec_reviewing":
      return reviewingHint("spec", t.review_back_state ?? reviewFallbackBackOf("spec"));
    case "spec_review_fixing":
      return `- ${TASK_STATE_LABELS[t.state]}です。仕様側の指摘を、タスクの${SPEC_FILES}で直します（コードは触らない）。${FIX_WITH_DESIGN}${FIX_RULE}${finishHint(t.state)}`;
    case "impl_step_writing":
      return `- ${TASK_STATE_LABELS[t.state]}です。${FOLLOW_DESIGN}${DESIGN_FINISHED_CHECK}いまのリスト（実装 N）にステップを書き、完了条件の行には印を付けてください（edit_task の add_step に goal: true）。${stepWritingNext(t.state)}`;
    case "impl_review_fix_step_writing":
      return `- ${TASK_STATE_LABELS[t.state]}です。${FOLLOW_DESIGN}☑ の付いた指摘を直すステップを、いまのリスト（修正 N）に書き、完了条件の行には印を付けてください（edit_task の add_step に goal: true）。${stepWritingNext(t.state)}`;
    case "spec_review_checking":
      return `${checkingHint(t.state, t.fix_scope_open_count, "impl_waiting")}${ASK_DESIGN}`;
    case "spec_review_fixed":
      return `- ${TASK_STATE_LABELS[t.state]}です（☑ の付いた仕様側の指摘を直し終えたところ。再レビューするか、設計か実装へ進むかは利用者が決めます）。再レビューを頼まれたら edit_task の state で${askRef(t.state, "spec_review")}に、設計を頼まれたら${askRef(t.state, "design")}に、実装を頼まれたら${askRef(t.state, "execute")}にしてから始めてください。`;
    case "design_writing":
      return `- ${TASK_STATE_LABELS[t.state]}です。止まったあとの続きを頼まれたのなら、もう${TASK_STATE_LABELS[t.state]}でも、始める前に edit_task の state で${stateRef(t.state)}を指定してください（作業するチャットをこのチャットにするため）。\n\n${DESIGN_RULES}\n\n${finishHint(t.state)}`;
    case "design_checking":
      return `- ${TASK_STATE_LABELS[t.state]}です（利用者が設計書と、直した仕様書を読み、実行するか直すかを決めます）。設計を直す・変更を戻すよう頼まれたら、edit_task の state で${DESIGN_REF}にしてから直し、終えたら${stateRef(t.state)}に戻します。質問や相談に答えるだけなら、状態は移しません。実行を頼まれたら${askRef(t.state, "execute")}に、仕様の再レビューを頼まれたら${askRef("spec_review_fixed", "spec_review")}にしてから始めてください。`;
    case "impl_waiting":
      return `- ${TASK_STATE_LABELS[t.state]}のタスクです（設計を頼むか、実装を始めるかは利用者が決めます）。${ASK_DESIGN}実装を頼まれたら${askRef(t.state, "execute")}にして、ステップを書くところから始めてください。`;
    case "implementing":
      return `- ${FOLLOW_DESIGN}作業を終えたら（ステップに全部チェックを入れたら）、edit_task の state で${nextRef(t.state)}にしてください（聞かずに移す）。`;
    case "impl_review_waiting":
      return `- ${TASK_STATE_LABELS[t.state]}です（実装後レビューを頼むか、そのまま${TASK_STATE_LABELS.done_checking}へ進めるかは利用者が決めます）。実装後レビューを頼まれたら edit_task の state で${askRef(t.state, "review")}にしてから始めてください。${DONE_BY_USER}`;
    case "impl_reviewing":
      return reviewingHint("impl", t.review_back_state ?? reviewFallbackBackOf("impl"));
    case "impl_review_checking":
      return checkingHint(t.state, t.fix_scope_open_count, "done_checking");
    case "impl_review_fixing":
      return `- ${TASK_STATE_LABELS[t.state]}です。いまのリスト（修正 N）のステップに沿って直します（チェックの付いたステップは変えない。コードも仕様書も直してよい）。${FOLLOW_DESIGN}${FIX_RULE}修正 N のステップに全部チェックを入れ、☑ の付いた指摘の対応も全部済んだら、edit_task の state で${nextRef(t.state)}にしてください（聞かずに移す）。`;
    case "impl_review_fixed":
      return `- ${TASK_STATE_LABELS[t.state]}です（☑ の付いたレビュー指摘を直し終えたところ。再レビューするか${TASK_STATE_LABELS.done_checking}へ進めるかは利用者が決めます）。再レビューを頼まれたら edit_task の state で${askRef(t.state, "review")}にしてから始めてください。${DONE_BY_USER}`;
    case "done_checking":
      return `- ${TASK_STATE_LABELS[t.state]}です（利用者が結果を確かめて、1 件の画面で完了にします。AI は完了にできません。片付けも利用者が選びます）。続き・直しを頼まれたら、edit_task の state で当たる状態へ戻してください（聞かずに移す）。`;
    case "done":
      return `- このタスクは${TASK_STATE_LABELS[t.state]}です。続き・直しを頼まれたら、edit_task の state で当たる状態へ戻してください（聞かずに移す）。`;
    case "cancelled":
      return `- このタスクは${TASK_STATE_LABELS[t.state]}です。続きを頼まれたら、edit_task の state で当たる状態へ戻してください（聞かずに移す）。`;
  }
}

/** 使い方の行（タスクにつながったチャットだけ） */
export const USAGE_LINES = [
  "- ステップを 1 つ終えたら（レビューの観点は 1 つ見たら viewpoint_id で）、すぐ check_step でチェックを入れてください（聞かずに使う。利用者の画面にすぐ出ます）。チェックの付いた観点も、ステップと同じく直さない・消さない・チェックを外さないでください。",
  "- チェックのないステップは、どのリストのものでも edit_task で聞かずに直す・消す（edit_step・remove_step）。チェックの付いたステップは直さない・消さない・チェックを外さないでください（誤りに気づいたら、チャットで利用者に伝える）。位置を指定せずに足す行は、いまのリストの完了条件の行の上に入ります（完了条件の行は add_step の goal: true で足し、付け替えは set_goal）。",
  `- 状態は edit_task の state で、どの状態へも聞かずに移せます（${WAITS_ASK_EXCEPTION}。チャットで頼まれたら、確かめを出さずに当たる状態へ移す。実装待ち・完了確認・取消・取消から戻すも。取消は reason に理由を添えられます）。${DONE_BY_USER}`,
  "- このタスクの作業で PR・Issue を作ったら、聞かずに edit_task の add_github でこのタスクに紐づけてください。ほかの PR・Issue の紐づけと外す（remove_github）のは、頼まれたときだけです。",
  `- ${WAITS_WHEN}。`,
];
