// 1 件の画面の「次にやること」の枠の中身を決める 1 つの関数。部品（NextAction.tsx）は、この答えを描くだけにする
import { isAiTurnState, taskTurnOf, type TaskState } from "@shared/chat/chatTask";
import type { SideCounts } from "@shared/tasks/findingHome";
import { lockChatLabel } from "@shared/tasks/lock";
import { baseName } from "@shared/foundation/path";
import { nameInDir, reviewRoundOf } from "@shared/tasks/names";
import { DESIGN_DIR_LABEL, reviewDirLabel } from "@shared/tasks/pathNames";
import { completedReviewCountOf, reviewTitle, type ReviewSide } from "@shared/tasks/reviews";
import { fixButtonOf, startButtonsOf, type StartButton } from "@shared/tasks/startButtons";
import { currentStepList, isStepWritingState, progressCountsList, progressKindOf, stepsOfList } from "@shared/tasks/steps";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { WORK_SECTION_LABELS } from "@/features/tasks/ui/detail/sections/workSectionModel";
import { finishedNoticeOf } from "@/features/tasks/ui/detail/taskNoticesModel";
import { stepDisplayOf } from "@/features/tasks/ui/detail/taskStepsModel";
import { taskChatToOpen } from "@/features/tasks/ui/taskChatModel";
import { stateActionsOf, type StateAction } from "@/features/tasks/ui/taskStateModel";
import {
  currentStepLine,
  LOCK_LOOKS,
  NEXT_ACTIONS,
  NO_FINDINGS_YET,
  NOTHING_TO_FIX,
  ONLY_REVIEW_FILE,
  OPERATION_BADGE,
  QUEUE_LOOKS,
  QUEUE_STUCK,
  reservationLookOf,
  resumeLookOf,
  REVIEW_RESULT_TITLES,
  STOPPED_BADGE,
  STOPPED_TEXTS,
  TOGETHER_BADGE,
  WORKING_BADGE,
  type NextActionBase,
  type NextActionTone,
  type WaitingLook,
} from "./nextActionTexts";

/** 枠の中で開けるファイル（タスクのフォルダからの相対。なければ null） */
export interface NextActionFiles {
  /** レビュー確認の側の、いちばん新しい AI のレビューのファイル */
  review: string | null;
  design: string | null;
  spec: string | null;
}

/** 枠を決める材料。ポップオーバーを開いている間は、これを丸ごと止める（状態だけを止めると、ロックや止まり方が先に届いてボタンが入れ替わり、書いた文が消えるため） */
export interface NextActionInput {
  projectId: number;
  detail: Pick<TaskDetail, "task" | "stall" | "step_lists" | "steps" | "chats" | "reviews">;
  counts: Record<ReviewSide, SideCounts>;
  /** まだ読めていなければ null（リンクも「まだありません」も出さない） */
  files: NextActionFiles | null;
}

/** 枠のボタン（primary = 塗りつぶし。いちばん右に 1 つだけ） */
export type NextButton = { primary: boolean } & (
  | { kind: "start"; button: StartButton }
  | { kind: "fix"; button: StartButton }
  | { kind: "move"; action: StateAction }
  | { kind: "open_chat"; chatId: number }
);

/** 枠のファイルを開くリンク（path はタスクのフォルダからの相対） */
export interface NextActionLink {
  label: string;
  path: string;
}

export interface NextActionView {
  tone: NextActionTone;
  /** 見出し（何の作業か・何をするか） */
  title: string;
  /** 見出しの横の、いまの様子（AI が作業中・操作待ち・回答待ちなど） */
  badge: string;
  /** 見出しに添える文（見出しとバッジで分かるなら null） */
  text: string | null;
  /** 右上の数（「実装 8/13」「未対応 5 件」） */
  progress: string | null;
  links: NextActionLink[];
  buttons: NextButton[];
  /** 片付けの選びと「完了にする」を中に出すか（完了確認） */
  closing: boolean;
}

/** レビュー確認の側（ほかの状態は null） */
export const checkingSideOf = (state: TaskState): ReviewSide | null => (state === "spec_review_checking" ? "spec" : state === "impl_review_checking" ? "impl" : null);

const start = (button: StartButton, primary: boolean): NextButton => ({ kind: "start", button, primary });
const openChat = (chatId: number, primary: boolean): NextButton => ({ kind: "open_chat", chatId, primary });

/** 状態を移すボタン（状態のメニューと同じ操作。押せない先なら出さない） */
function moveTo(task: TaskSummary, to: TaskState | null, primary: boolean): NextButton[] {
  const action = to === null ? undefined : stateActionsOf(task).find((a) => a.to === to && a.disabled === null);
  return action === undefined ? [] : [{ kind: "move", action, primary }];
}

/**
 * 作業の進み（「観点 2/4」「実装 8/13」「レビュー修正 2/5・対応済み 1/3」。数えるものがない・ステップを書いている途中なら null）。
 * 進みを数えない状態（設計中）でも、前のレビューの ☑ の数は残っている。出すと設計の進みに見えるので null
 */
function progressOf(task: TaskSummary): string | null {
  if (isStepWritingState(task.state)) return null;
  const kind = progressKindOf(task.state);
  if (kind === null) return null;
  const count = task.steps_total > 0 ? `${task.steps_checked}/${task.steps_total}` : null;
  if (kind === "viewpoints") return count && `観点 ${count}`;
  if (task.state === "implementing") return count && `${WORK_SECTION_LABELS.impl} ${count}`;
  const steps = kind === "list" && count !== null ? [`${WORK_SECTION_LABELS.review_fix} ${count}`] : [];
  const fixes = task.fix_selected_total > 0 ? [`対応済み ${task.fix_selected_done}/${task.fix_selected_total}`] : [];
  return [...steps, ...fixes].join("・") || null;
}

/** いま進めているステップの名前（いまの作業のリストの、上から初めの未チェックの 1 行目。なければ null） */
function currentStepText({ task, step_lists, steps }: NextActionInput["detail"]): string | null {
  if (isStepWritingState(task.state) || progressKindOf(task.state) !== "list") return null;
  const list = currentStepList(step_lists);
  if (list === null || !progressCountsList(task.state, list.kind)) return null;
  const step = stepsOfList(steps, list.id).find((s) => s.checked_at === null);
  return step === undefined ? null : stepDisplayOf(step).title;
}

const viewOf = (tone: NextActionTone, title: string, badge: string, text: string | null, patch: Partial<NextActionView> = {}): NextActionView => ({
  tone,
  title,
  badge,
  text,
  progress: null,
  links: [],
  buttons: [],
  closing: false,
  ...patch,
});

/** 待っている様子の枠（keepOn = 出してよい「続ける」。並びは「続ける」・「チャットを開く」） */
const waitingView = (title: string, look: WaitingLook, chat: { id: number; name: string }, progress: string | null, keepOn: readonly StartButton[]): NextActionView =>
  viewOf(look.tone, title, look.badge, look.text(lockChatLabel({ chat_name: chat.name })), {
    progress,
    buttons: [...(look.keepOn ? keepOn.map((b) => start(b, false)) : []), openChat(chat.id, look.openFirst)],
  });

/** AI の番: ロック → 止まり方（送信待ち・再開）→ 全部済んだ → 止まっている、の順に、先に当てはまるもの */
function aiView({ projectId, detail }: NextActionInput, base: NextActionBase): NextActionView {
  const { task, stall } = detail;
  const { title } = base;
  const { lock } = task;
  const progress = progressOf(task);
  const keepOn = startButtonsOf(task.state);
  if (lock !== null) {
    // 前の作業が終わっても送られない（前の予約が答えを待っている・送信待ちを止めた）なら、「自動で始まります」と言わない
    const look = lock.stuck ? QUEUE_LOOKS[lock.stuck] : LOCK_LOOKS[lock.kind];
    if (look !== null) return waitingView(title, look, { id: lock.chat_id, name: lock.chat_name }, progress, []);
    const step = currentStepText(detail);
    return viewOf("ai", title, WORKING_BADGE, step === null ? null : currentStepLine(step), { progress, buttons: [openChat(lock.chat_id, false)] });
  }
  // 選ぶのはチャットの予約の行で行う（文や変更の行き先を見てから選べるように、ここには開くボタンだけを出す）
  if (stall?.kind === "reservation") return waitingView(title, reservationLookOf(stall.text, stall.error), stall.chat, progress, []);
  // 待つ理由がないのに残っている依頼は、送る準備の間に止められたもの（自動では送られない）
  if (stall?.kind === "queue") return waitingView(title, stall.reason === null ? QUEUE_STUCK : QUEUE_LOOKS[stall.reason], stall.chat, progress, []);
  // いまの依頼も送信待ちに残っていれば、「続ける」はその依頼を外してしまうので出さない
  if (stall?.kind === "resume") return waitingView(title, resumeLookOf(stall.wait), stall.chat, progress, stall.request_queued ? [] : keepOn);
  const finished = finishedNoticeOf(task);
  if (finished !== null) {
    // 最後のチェックのあと、コミットの前に AI が止まることがあるので「続ける」も残す
    return viewOf("human", title, OPERATION_BADGE, finished.text, { progress, buttons: [...keepOn.map((b) => start(b, false)), ...moveTo(task, finished.to, true)] });
  }
  if (keepOn.length > 0) return viewOf("human", title, STOPPED_BADGE, STOPPED_TEXTS.keepOn, { progress, buttons: keepOn.map((b) => start(b, true)) });
  const chat = taskChatToOpen(task, projectId, detail.chats);
  if (chat !== null) return viewOf("human", title, STOPPED_BADGE, STOPPED_TEXTS.steps, { buttons: [openChat(chat.id, false)] });
  return viewOf("human", title, STOPPED_BADGE, STOPPED_TEXTS.noChat, { buttons: moveTo(task, base.move, false) });
}

/** レビュー確認: 直す範囲に未対応があれば直すボタン、なければ次へ進むボタン */
function checkingView({ detail: { task, reviews }, counts, files }: NextActionInput, base: NextActionBase, side: ReviewSide): NextActionView {
  const file = files?.review ?? null;
  const round = file === null ? null : reviewRoundOf(nameInDir(file), side);
  const links = file === null ? [] : [{ label: round === null ? baseName(file) : reviewTitle(side, round), path: file }];
  const open = task.fix_scope_open_count;
  const fix = fixButtonOf(task.state);
  if (open > 0 && fix !== null) {
    // 実装後レビューの修正では仕様レビューの残りも一緒に直すので、いくつ入っているかを添える
    const left = side === "impl" ? counts.spec.open : 0;
    const progress = `未対応 ${open} 件${left > 0 ? `（うち仕様レビューの残り ${left} 件）` : ""}`;
    return viewOf("human", base.title, OPERATION_BADGE, base.text, { progress, links, buttons: [{ kind: "fix", button: fix, primary: true }] });
  }
  const title = REVIEW_RESULT_TITLES[side];
  // 跡は、この側のものだけを見る（仕様レビューの記録があっても、実装後レビューをしたことにはならない）
  const recorded = counts[side].total > 0 || completedReviewCountOf(reviews, side) > 0;
  if (recorded) return viewOf("human", title, OPERATION_BADGE, NOTHING_TO_FIX[side], { links, buttons: moveTo(task, base.move, true) });
  if (file !== null) return viewOf("human", title, OPERATION_BADGE, ONLY_REVIEW_FILE, { links, buttons: moveTo(task, base.move, true) });
  // レビューした跡がなければ、進むボタンを目立たせない。ファイルの一覧を読めていなければ、ファイルがあるかには触れない
  const text = files === null ? NO_FINDINGS_YET : `レビューのファイル（「${reviewDirLabel(side)}」の中）も指摘も、まだありません。`;
  return viewOf("human", title, OPERATION_BADGE, text, { buttons: moveTo(task, base.move, false) });
}

/** 人の番（仕様作成は、人と AI） */
function humanView(input: NextActionInput, base: NextActionBase): NextActionView {
  const { files } = input;
  const { task } = input.detail;
  const side = checkingSideOf(task.state);
  if (side !== null) return checkingView(input, base, side);
  const both = taskTurnOf(task.state) === "both";
  const starts = startButtonsOf(task.state).map((b) => start(b, b.kind === base.primary));
  const design = task.state === "design_checking" ? files : null;
  const text = design !== null && design.design === null ? `設計書（「${DESIGN_DIR_LABEL}」の中の .md か .html）がまだありません。` : base.text;
  return viewOf(both ? "both" : "human", base.title, both ? TOGETHER_BADGE : OPERATION_BADGE, text, {
    links: design === null ? [] : [design.design, design.spec].flatMap((path) => (path === null ? [] : [{ label: baseName(path), path }])),
    buttons: [...moveTo(task, base.move, false), ...starts.filter((b) => !b.primary), ...starts.filter((b) => b.primary)],
    closing: task.state === "done_checking",
  });
}

/** 枠の中身（完了・取消は枠を出さないので null） */
export function nextActionOf(input: NextActionInput): NextActionView | null {
  const { state } = input.detail.task;
  const base = NEXT_ACTIONS[state];
  if (base === null) return null;
  return isAiTurnState(state) ? aiView(input, base) : humanView(input, base);
}

/** 1 行に縮めたときに残すボタンの位置（塗りつぶし。なければ「チャットを開く」、それもなければいちばん右。ボタンがなければ -1） */
export function compactButtonAt(buttons: readonly NextButton[]): number {
  const primary = buttons.findIndex((b) => b.primary);
  if (primary >= 0) return primary;
  const open = buttons.findIndex((b) => b.kind === "open_chat");
  return open >= 0 ? open : buttons.length - 1;
}
