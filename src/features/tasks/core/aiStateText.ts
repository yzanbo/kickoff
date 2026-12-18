// 状態ごとに AI へ伝える、次にすることの 1 行と使い方の行（指示に添えるタスクの文脈の終わりと read_task に出す。純粋な関数）。
// edit_task の state に渡す値が分かるよう、状態の名前に id を添える
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { nextStateOf } from "@shared/tasks/flow";
import { reviewFileName } from "@shared/tasks/names";
import { REVIEW_SIDE_LABELS, reviewCheckingStateOf, type ReviewSide } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";

/** レビューのファイルの名前の並び（タスクのフォルダの中。側ごと。「レビュー N.md」は実装後レビューの古い名前） */
const reviewFileNames = (side: ReviewSide): string => `\`${reviewFileName(side, 1)}\`・\`${reviewFileName(side, 2)}\`…`;
/** レビューの指摘を書くファイルの決まり（頼み方の既定の文と同じ。N は側ごとのレビューの回の番号） */
const reviewFiles = (side: ReviewSide): string =>
  `タスクのフォルダの \`${reviewFileName(side, 1)}\`（2 回目からは \`${reviewFileName(side, 2)}\` のように、いまのレビューの回の番号を付ける）`;

/** 状態の名前と id（「実装後レビュー待ち（impl_review_waiting）」） */
const stateRef = (state: TaskState): string => `${TASK_STATE_LABELS[state]}（${state}）`;

/**
 * レビュー中の次にすること（観点を書いて見る・指摘を登録する・ファイルにまとめる・終えたら確認へ）。観点を書くなどの作業の書き込みで回が始まり、
 * 確認へ移すと回を終えて件数を固める。ほかの状態へ移すとレビューを中断して戻してから移す
 */
function reviewingHint(side: ReviewSide): string {
  const part = side === "impl" ? "。part でコード（code）と仕様（spec）に分ける" : "";
  return [
    `- ${REVIEW_SIDE_LABELS[side]}中です。始めにレビューの観点を書き（edit_task の write_viewpoints${part}。書くとレビューの回が始まる）、1 つ見たら check_step の viewpoint_id でチェックを入れます。`,
    "見つけた問題は edit_task の add_finding で登録します。指摘ごとにチップを選び、AI が決めて直してよいものは「AI に任せてよい」（☑ が付く）、人に聞きたいものは「人の判断が要る」（needs_human: true と、問い question・選択肢 options（おすすめに recommended）・「直さない」の理由 skip_reason）にします。",
    "修正済みの指摘に同じ問題が残っていれば edit_task の update_finding（finding_status: open）で再指摘し、チップを付け直します。見送りの指摘を未対応に戻すときは、いつも「人の判断が要る」にして、前に直さないと決めたことに触れた問いと選択肢を添えます。",
    `最初から見直すときは edit_task の new_review で新しい回にします。必要に応じて${reviewFiles(side)}にもまとめ、要点をチャットにも答えてください。`,
    `指摘がなくても、終えたら edit_task の state で${stateRef(reviewCheckingStateOf(side))}にしてください（聞かずに移す。ほかの状態へ移すと、レビューを中断して入る前の状態へ戻してから移します）。`,
  ].join("");
}

/** 作業を終えたら次へ移す文（AI の番の状態の「次へ」。次へのない状態は空） */
function finishHint(state: TaskState): string {
  const next = nextStateOf(state);
  return next === null ? "" : `作業を終えたら、edit_task の state で${stateRef(next)}にしてください（聞かずに移す）。`;
}

/** 直す指摘の決まり（修正の状態で添える。答えのない「人の判断が要る」指摘は、聞かずに直さない） */
const FIX_RULE =
  "☑ の付いた指摘だけを、答えがあればその答えに従って直し、1 件直すたびに edit_task の update_finding（finding_status: fixed、note に修正内容）で修正済みにしてください。☑ の付いた「人の判断が要る」指摘に答えがなければ、直し始める前にチャットで聞き、edit_task の answer_finding で答えを書いてください。「そのほか」の答えが直さない意味なら、update_finding の wont_fix で見送りにします。";

/** 確認の状態の 1 行（直す範囲に未対応がなければ「指摘なし」のバッジが出ている。AI は先へ進めず、利用者が進めるのを待つ） */
function checkingHint(state: TaskState, scopeOpen: number, then: TaskState): string {
  if (scopeOpen > 0) return `- ${TASK_STATE_LABELS[state]}です（利用者がレビュー指摘を読み、☑ で直すものを選んで直すか、見送るか、先へ進めるかを決めます）。`;
  return `- ${TASK_STATE_LABELS[state]}です。直す範囲に未対応の指摘はありません（指摘なし）。自分では先へ進めず、チャットで頼まれたら edit_task の state で${stateRef(then)}にしてください。`;
}

/** 状態ごとに、次にすることの 1 行 */
export function nextStepHint(
  t: Pick<TaskSummary, "state" | "review_completed_count" | "steps_total" | "steps_checked" | "fix_selected_total" | "fix_selected_done" | "fix_scope_open_count">,
): string {
  const allFixed = t.fix_selected_total > 0 && t.fix_selected_done >= t.fix_selected_total;
  switch (t.state) {
    case "spec_writing":
      return t.review_completed_count > 0
        ? `- 仕様作成のタスクです（レビューを終えたあと）。いちばん新しいレビューのファイル（${reviewFileNames("spec")}や${reviewFileNames("impl")}の番号の大きいもの）の指摘をもとに、ステップを下書きして、実装待ちにする確かめ（propose_task の confirm_steps）を出してください。`
        : "- 仕様作成のタスクです。実行を頼まれたら、先にステップを下書きして、実装待ちにする確かめ（propose_task の confirm_steps）を出してください。";
    case "spec_reviewing":
      return reviewingHint("spec");
    case "spec_review_fixing":
      return allFixed
        ? `- ☑ の付いた指摘の対応が全部済みました。${finishHint(t.state)}`
        : `- 仕様レビュー修正中です。仕様側の指摘をタスクのフォルダの .md で直します（コードは触らない）。${FIX_RULE}${finishHint(t.state)}`;
    case "impl_step_writing":
      return `- ${TASK_STATE_LABELS[t.state]}です。いまのリストにステップを書き、完了条件の行には印を付けてください（edit_task の add_step に goal: true）。${finishHint(t.state)}`;
    case "impl_review_fix_step_writing":
      return `- ${TASK_STATE_LABELS[t.state]}です。☑ の付いた指摘を直すステップを、いまのリストに書き、完了条件の行には印を付けてください（edit_task の add_step に goal: true）。${finishHint(t.state)}`;
    case "spec_review_checking":
      return checkingHint(t.state, t.fix_scope_open_count, "impl_waiting");
    case "spec_review_fixed":
      return `- ${TASK_STATE_LABELS[t.state]}です（次にすることは利用者が決めます）。`;
    case "impl_waiting":
      return `- 実装待ちのタスクです。作業を始めるときは edit_task の state で${stateRef("implementing")}にしてください。`;
    case "implementing":
      return t.steps_total > 0 && t.steps_checked === t.steps_total
        ? `- ステップは全部チェック済みです。${finishHint("implementing")}`
        : `- 作業を終えたら（ステップに全部チェックを入れたら）、edit_task の state で${stateRef("impl_review_waiting")}にしてください（聞かずに移す）。`;
    case "impl_review_waiting":
      return `- 実装後レビュー待ちです（実装後レビューを頼むか、そのまま完了にするかは利用者が決めます）。実装後レビューを頼まれたら edit_task の state で${stateRef("impl_reviewing")}にしてから始めてください。`;
    case "impl_reviewing":
      return reviewingHint("impl");
    case "impl_review_checking":
      return checkingHint(t.state, t.fix_scope_open_count, "done");
    case "impl_review_fixing":
      return allFixed
        ? `- ☑ の付いた指摘の対応が全部済みました。${finishHint("impl_review_fixing")}`
        : `- 実装後レビュー修正中です。いまのリスト（直し N）のステップに沿って直します（チェックの付いたステップは変えない。コードも .md も直してよい）。${FIX_RULE}全部終えたら edit_task の state で${stateRef("impl_review_fixed")}にしてください。`;
    case "impl_review_fixed":
      return `- 実装後レビュー修正済みです（☑ の付いたレビュー指摘を直し終えたところ。再レビューするか完了にするかは利用者が決めます）。再レビューを頼まれたら edit_task の state で${stateRef("impl_reviewing")}にしてから始めてください。`;
    case "done":
      return "- このタスクは完了です。続き・直しを頼まれたら、edit_task の state で当たる状態へ戻してください（聞かずに移す）。";
    case "cancelled":
      return "- このタスクは取消です。続きを頼まれたら、edit_task の state で当たる状態へ戻してください（聞かずに移す）。";
  }
}

/** 使い方の行（タスクにつながったチャットだけ） */
export const USAGE_LINES = [
  "- ステップを 1 つ終えたら（レビューの観点は 1 つ見たら viewpoint_id で）、すぐ check_step でチェックを入れてください（聞かずに使う。利用者の画面にすぐ出ます）。チェックの付いた観点も、ステップと同じく直さない・消さない・チェックを外さないでください。",
  "- チェックのないステップは、どのリストのものでも edit_task で聞かずに直す・消す（edit_step・remove_step）。チェックの付いたステップは直さない・消さない・チェックを外さないでください（誤りに気づいたら、チャットで利用者に伝える）。位置を指定せずに足す行は、いまのリストの完了条件の行の上に入ります（完了条件の行は add_step の goal: true で足し、付け替えは set_goal）。",
  "- 状態は edit_task の state で、どの状態へも聞かずに移せます（チャットで頼まれたら当たる状態へ移す。完了・取消も。取消は reason に理由を添えられます）。仕様作成のタスクを実装待ちにするときは、propose_task の confirm_steps で確かめを出してください（押すのは利用者。出したら待たずに作業を続け、結果は次に送るときに Kickoff が知らせます）。",
  "- このタスクの作業で PR・Issue を作ったら、聞かずに edit_task の add_github でこのタスクに紐づけてください。ほかの PR・Issue の紐づけと外す（remove_github）のは、頼まれたときだけです。",
];
