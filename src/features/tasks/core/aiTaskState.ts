// タスクの AI ツールによる状態変更（edit_task の kind: state）。どの状態へも聞かずに移せる（flow.ts。完了だけは、レビューを中断して戻るときしか入れない）。レビュー中から移すときは、確認へなら回を終え、
// ほかへなら中断して入る前の状態へ戻してから移す（stateEdits.ts）。レビュー中へ移したときは、AI が実際にレビューを始めるので回を始める。
// 作業場所を記録するのは同じプロジェクトのチャットからだけで、実装・修正の状態へ入るとき（aiImplWorkplaceOf）とレビューの回
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { Project } from "@shared/projects/types";
import { DESIGN_FINISHED_CHECK, DESIGN_RULES, FIX_WITH_DESIGN, FOLLOW_DESIGN, IMPL_REVIEW_FOCUS, REVIEW_WITH_DESIGN, SPEC_FILES } from "@shared/tasks/promptRules";
import { reviewingSideOf, reviewTitle } from "@shared/tasks/reviews";
import { isStepWritingState } from "@shared/tasks/steps";
import { aiImplWorkplaceOf, IMPL_WORK_STATES, implElsewhereOf, workplaceOfChat, type TaskWorkplace } from "@shared/tasks/workplace";
import { AI_DONE_REFUSED, askRef, nextRef, stepWritingNext } from "./aiStateText";
import { need, type TaskToolDeps } from "./aiTaskBase";
import { beganText, chatReviewWorkplace } from "./aiTaskReviews";
import type { TaskRow } from "./db/tasks";
import { AI_REVIEW_NOT_STARTED, reviewBackOf, reviewLeaveOf } from "./reviewRoundModel";
import { claimsByMove } from "./workerModel";

/** 完了確認・取消にしたあとの片付けの案内（人が 1 件の画面の片付けの知らせで、片付けるか、移す前へ戻すかを選ぶので、AI は自分では片付けない） */
const CLEANUP_BY_USER = "片付け（つないだチャットのアーカイブか削除・ワークツリーを消す）は、利用者が 1 件の画面の片付けの知らせで選びます。";

/**
 * 移したあとに次にすること（null = 添えない。人の番の状態では、AI は自分で先へ進めずに止まる）。状態を足したら、ここに書かないと型の誤りになる。
 * 移す先の名前と id は表から引く（nextRef・askRef）
 */
const AFTER_MOVE: Record<TaskState, string | null> = {
  // ステップの進みに合わせた案内はタスクの文脈（aiStateText.ts の状態ごとの案内）で出す。設計書の決まりは、「実装の続きをして」でステップ作成を通らずに
  // 入ったときにも、その作業のあいだに届くよう、ここでも添える（文脈は送るたびに作るので、作業の途中では変わらない）
  implementing: FOLLOW_DESIGN,
  impl_waiting: "設計を頼むか、実装を始めるかは利用者が決めます。",
  spec_review_fixed: "再レビューか、設計か実装へ進むかは利用者が決めます。",
  design_writing: `${DESIGN_RULES}\n\n終えたら${nextRef("design_writing")}にしてください。`,
  design_checking: "利用者が設計書と、直した仕様書を読み、実行するか、チャットで直すかを決めます（自分では先へ進めない）。",
  impl_review_waiting: `実装後レビューを頼むか、そのまま${TASK_STATE_LABELS.done_checking}へ進めるかは利用者が決めます。`,
  spec_reviewing:
    `始めにレビューの観点を書き（edit_task の write_viewpoints）、1 つ見たら check_step の viewpoint_id でチェックを入れます。${REVIEW_WITH_DESIGN}見つけた問題は edit_task の add_finding で登録し、終えたら${nextRef("spec_reviewing")}にしてください。`,
  impl_reviewing:
    `始めにレビューの観点を書き（edit_task の write_viewpoints。part でコード（code）と仕様（spec）に分ける）、1 つ見たら check_step の viewpoint_id でチェックを入れます。${IMPL_REVIEW_FOCUS}見つけた問題は edit_task の add_finding で登録し（再指摘は update_finding で未対応に戻す）、終えたら${nextRef("impl_reviewing")}にしてください。`,
  spec_review_checking: "利用者がレビュー指摘を読み、☑ で直すものを選んで直すか、設計を頼むか、実装待ちにするかを決めます（指摘がなくても、自分では先へ進めない）。",
  spec_review_fixing: `☑ の付いた仕様側の指摘だけを、${SPEC_FILES}で直し（答えのない「人の判断が要る」指摘は先にチャットで聞いて answer_finding で書く）、1 件直すたびに update_finding（fixed）で修正済みにしてください。${FIX_WITH_DESIGN}`,
  impl_review_checking: `利用者がレビュー指摘を読み、☑ で直すものを選んで直すか、見送るか、${TASK_STATE_LABELS.done_checking}へ進めるかを決めます（指摘がなくても、自分では先へ進めない）。`,
  impl_review_fixing: `☑ の付いた指摘だけを直し（答えのない「人の判断が要る」指摘は先にチャットで聞いて answer_finding で書く）、1 件直すたびに update_finding（fixed）で修正済みにしてください。${FOLLOW_DESIGN}`,
  impl_review_fixed: `再レビュー（実装後レビューを頼む）か${TASK_STATE_LABELS.done_checking}かは利用者が決めます。`,
  impl_step_writing: `${FOLLOW_DESIGN}${DESIGN_FINISHED_CHECK}いまのリスト（実装 N）にステップを書いてください（完了条件の行は add_step の goal: true）。${stepWritingNext("impl_step_writing")}`,
  impl_review_fix_step_writing: `${FOLLOW_DESIGN}いまのリスト（修正 N）に、☑ の付いた指摘を直すステップを書いてください（完了条件の行は add_step の goal: true）。${stepWritingNext("impl_review_fix_step_writing")}`,
  spec_writing: `ステップ・チェック・直す指摘の ☑ はそのままです。利用者と仕様を考え、仕様レビューを頼まれたら${askRef("spec_writing", "spec_review")}に、設計を頼まれたら${askRef("impl_waiting", "design")}に、${TASK_STATE_LABELS.impl_waiting}などほかの状態へもチャットで頼まれたら edit_task の state で聞かずに移してください。`,
  done_checking: `利用者が結果を確かめて、1 件の画面で完了にします（AI は完了にできない）。${CLEANUP_BY_USER}`,
  // 入るのは、完了のタスクで始めたレビューを中断したときだけ（片付けの知らせは出ない）
  done: "始める前の状態（利用者が前に確かめた完了）に戻しただけです。",
  cancelled: CLEANUP_BY_USER,
};

/** 移したあとに添える、次にすること（添えなければ空） */
export const afterMoveHint = (to: TaskState): string => AFTER_MOVE[to] ?? "";

/** 前の実装がほかのワークツリーにあるときに添える、進める前に聞くことの案内（なければ空。場所は、ブランチのないワークツリーもあるのでフォルダで書く） */
const elsewhereHint = (to: TaskState, elsewhere: string | null): string =>
  elsewhere === null
    ? ""
    : `前の実装は \`${elsewhere}\` にあります。${isStepWritingState(to) ? "ステップを書く" : "作業を始める"}前に、そこへ移って進めるかを利用者に聞いてください（移るなら move_workplace で移ってから続ける）。`;

/**
 * AI が to へ移すときの実装の作業場所: record = 記録するもの（しなければ undefined。決まりは aiImplWorkplaceOf）・elsewhere = 前の実装のある、
 * このチャットと違うワークツリー（implElsewhereOf）。いまの記録を確かめるのは、記録があって実装・修正の状態へ入るときだけ
 * （ワークツリーの一覧を読むので、要らないときは読まない）
 */
async function implWorkplaceOnMove(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  self: Chat,
  to: TaskState,
): Promise<{ record: TaskWorkplace | undefined; elsewhere: string | null }> {
  const chat = self.project_id === project.id ? workplaceOfChat(self) : null;
  const recorded = chat !== null && row.impl_workplace_kind !== null && IMPL_WORK_STATES.includes(to) ? await d.implWorkplace(project, row) : null;
  const move = { from: row.state, to };
  return { record: aiImplWorkplaceOf(move, chat, recorded) ?? undefined, elsewhere: implElsewhereOf(move, chat, recorded) };
}

/**
 * もうその状態のタスクに、同じ状態を指定されたときの返事。作業の書き込みのない状態（claimsByMove。設計中）では、作業を頼まれたチャットの外から
 * 指定されたら、そのチャットに替える（替えないとロックがかからず、前のチャットの自動の再開と重なって 2 つが同じ設計書を書くため）。
 * 替えるのは書き込みなので、状態を移すときと同じ承認を通す
 */
async function stayInState(d: TaskToolDeps, project: Project, row: TaskRow, label: string, chatId: number, approve: (what: string) => Promise<void>): Promise<string> {
  const name = TASK_STATE_LABELS[row.state];
  const already = `${label}は、もう${name}です。`;
  if (!claimsByMove(row.state) || d.service.locks.underWorker(row, chatId)) return already;
  await approve(`${name}の作業をこのチャットで続ける`);
  switch (d.edits.claimWorker(project, row.number, chatId, row.state)) {
    case "claimed":
      return `${already}このチャットで続きを始めます。`;
    case "kept":
      return already;
    case "left":
      return `承認を待つ間に、${label}は${TASK_STATE_LABELS[d.service.require(project, row.number).state]}に移りました。始める前に利用者に確かめてください。`;
  }
}

/** edit_task の state 更新を処理する（共通チャットなど別プロジェクトからの更新では作業場所を記録しない。reason は取消にするときの理由で、省ける） */
export async function runTaskStateTool(
  d: TaskToolDeps,
  project: Project,
  row: TaskRow,
  label: string,
  self: Chat,
  chatId: number,
  rawState: TaskState | undefined,
  reason: string | undefined,
  approve: (what: string) => Promise<void>,
): Promise<string> {
  const to = need(rawState, "state", "state");
  if (row.state === to) return stayInState(d, project, row, label, chatId, approve);
  const leaving = reviewingSideOf(row.state);
  const finishing = leaving !== null ? d.service.reviews.startedReview(row.id, leaving) : undefined;
  const back = reviewBackOf(d.service.records.events.lastStateChange(row.id), row.state);
  const leave = back === null ? null : reviewLeaveOf(row.state, to, finishing !== undefined, back);
  // 回が始まる前に確認へ移すのと、完了へ入れるのは、承認を聞く前に断る（setState も同じ決まりで断る）
  if (leave?.kind === "not_started") throw new Error(AI_REVIEW_NOT_STARTED);
  if (to === "done" && !(leave?.kind === "interrupt" && leave.then === null)) throw new Error(AI_DONE_REFUSED);
  await approve(`状態を${TASK_STATE_LABELS[to]}にする`);
  const implWorkplace = await implWorkplaceOnMove(d, project, row, self, to);
  await d.edits.setState(project, row.number, to, "ai", { implWorkplace: implWorkplace.record, chatId, ...(to === "cancelled" ? { reason } : {}) });
  const interrupted = back === null || back === to ? "（レビューを中断しました）" : `（レビューを中断して${TASK_STATE_LABELS[back]}に戻してから移しました）`;
  const left = leave === null ? "" : finishing && leave.kind === "finish" ? `（${reviewTitle(finishing.side, finishing.review_number)}を終えました）` : interrupted;
  const entering = reviewingSideOf(to);
  let began = "";
  if (entering !== null) {
    const before = d.service.reviews.startedReview(row.id, entering);
    const open = d.service.reviews.openReview(row.id, entering);
    began = beganText(before, open, await d.edits.reviews.begin(project, row.number, entering, chatReviewWorkplace(self, project)));
  }
  d.turnNotes.moved(chatId, project.id, row.number, to);
  return `${label}を${TASK_STATE_LABELS[to]}にしました${left}${began}。${elsewhereHint(to, implWorkplace.elsewhere)}${afterMoveHint(to)}`;
}
