// 1 件の画面の頼むボタン（状態ごとの並びと移す先は @shared/tasks/startButtons）で頼む: 新しいチャットで始める（コアが最初の作業の前につなぎ、ボタンの移す先へ移す）・
// いまあるチャットに送る（作業場所を移すなら、移してから送る予約に置く。作業中なら送信待ちへ）。どちらもワークツリーの用意を待たず、すぐチャットを開く（様子はチャットの予約の行に出る）
import type { Chat } from "@shared/chat/types";
import type { ReserveMoveBody } from "@shared/chat/reservation";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import { isFixButton, type StartButton } from "@shared/tasks/startButtons";
import type { ProviderId } from "@shared/settings/types";
import type { ReviewTaskChatResult, StartTaskChatResult, TaskChatOptionsPatch, TaskDetail, TaskSummary } from "@shared/tasks/types";
import type { TaskWorkplace } from "@shared/tasks/workplace";
import { confirm, type ConfirmOptions } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { addChat, chatTargetName, checkBusyWorkplace, openChat } from "@/features/chat/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import type { StartAt } from "./taskStartModel";

export interface StartNewChatEffects {
  checkBusy: typeof checkBusyWorkplace;
  applyDetail(projectId: number, detail: TaskDetail): void;
  invalidateWorktrees(projectId: number): void;
  registerChat(chat: Chat): void;
  showChat(chat: Chat): void;
}

const DEFAULT_NEW_CHAT_EFFECTS: StartNewChatEffects = {
  checkBusy: checkBusyWorkplace,
  applyDetail: putTaskDetail,
  invalidateWorktrees: (projectId) => worktreesStore.invalidate(projectId),
  registerChat: addChat,
  showChat: openChat,
};

/**
 * 新しいチャットで始める（kind = 押したボタンの頼み方。コアがいまの状態のボタンを確かめて移す。at.newWorktree があれば、選んだ元から
 * ワークツリーを作ってそこで（用意を待たずに開き、できたら頼む文を送る）。at.worktreePath があれば、いまあるそのワークツリーで）。
 * checkBusy は、本体で始めるときに、作業中のほかのチャットをダイアログで確かめるか（作業場所の枠に知らせを出すボタンは、確かめない）。
 * draft は、用意を取りやめたらポップオーバーへ戻す内容。始めたかを返す（やめたら false）
 */
export async function startInNewChat(
  projectId: number,
  task: TaskSummary,
  kind: TaskPromptKind,
  text: string,
  at: StartAt,
  opts: { checkBusy?: { initialBranch: string } | null; provider?: ProviderId; options?: TaskChatOptionsPatch; draft?: TaskStartDraft; effects?: Partial<StartNewChatEffects> } = {},
): Promise<boolean> {
  const fx = { ...DEFAULT_NEW_CHAT_EFFECTS, ...opts.effects };
  let target = at.newWorktree;
  if (target === null && at.worktreePath === null && opts.checkBusy) {
    const choice = await fx.checkBusy(projectId, null, { initialBranch: opts.checkBusy.initialBranch, onExisting: "checkout" });
    if (!choice) return false;
    if (choice !== "here") target = choice;
  }
  const body = {
    text,
    kind,
    ...(target !== null ? { new_worktree_branch: target.branch, new_worktree_base: target.base, ...(opts.draft ? { draft: opts.draft } : {}) } : at.worktreePath !== null ? { worktree_path: at.worktreePath } : {}),
    ...(opts.provider !== undefined ? { provider: opts.provider } : {}),
    ...(opts.options !== undefined ? { options: opts.options } : {}),
  };
  const { chat, detail } = await tasksApi("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: task.number },
    body,
  });
  fx.applyDetail(projectId, detail);
  // 新しいワークツリーを作ったら、ブランチの一覧をすぐ取り直す（チップ・タブの作業場所の色）
  if (target !== null) fx.invalidateWorktrees(projectId);
  // 知らせより先に開くので、知っているチャットに入れてから
  fx.registerChat(chat);
  fx.showChat(chat);
  return true;
}

export interface FixChatEffects {
  applyDetail(projectId: number, detail: TaskDetail): void;
  showChat(chat: Chat): void;
  notifyQueued(chat: Chat): void;
}

const DEFAULT_FIX_EFFECTS: FixChatEffects = {
  applyDetail: putTaskDetail,
  showChat: openChat,
  notifyQueued: (chat) => showToast(`${chatTargetName(chat)}の送信待ちに入れました`),
};

/** いまあるチャットへ実装後レビューを頼む（コアが照らし合わせ、実装後レビュー中へ移してから、空きなら今すぐ・作業中なら送信待ちへ送る） */
export async function reviewInExistingChat(
  projectId: number,
  number: number,
  chatId: number,
  text: string,
  effects: FixChatEffects = DEFAULT_FIX_EFFECTS,
  options?: TaskChatOptionsPatch,
): Promise<ReviewTaskChatResult> {
  const res = await tasksApi("POST /api/projects/:projectId/tasks/:number/review-chat", {
    params: { projectId, number },
    body: { chat_id: chatId, text, ...(options !== undefined ? { options } : {}) },
  });
  effects.applyDetail(projectId, res.detail);
  effects.showChat(res.chat);
  if (res.result === "queued") effects.notifyQueued(res.chat);
  return res;
}

/** 作業場所を移してから頼むときの、移す先と、取りやめたらポップオーバーへ戻す内容 */
export interface StartMove {
  move: ReserveMoveBody;
  draft?: TaskStartDraft;
}

/**
 * いまあるチャットに、直すボタン（fix-chat）か、直すボタンと実装後レビューのほかの頼むボタン（start-chat）で頼む。コアがロックを確かめ、ボタンの移す先へ移し、
 * 作業を頼まれたチャットを決めてから送る（move があれば、作業場所を移してから送る予約に置く）。送れたときだけ画面を書き換え、断られたらエラーを投げる
 */
export async function askInExistingChat(
  route: "fix-chat" | "start-chat",
  projectId: number,
  number: number,
  body: { chat_id: number; text: string; kind: TaskPromptKind; options?: TaskChatOptionsPatch } & Partial<StartMove>,
  effects: FixChatEffects = DEFAULT_FIX_EFFECTS,
): Promise<StartTaskChatResult> {
  const res = await tasksApi(`POST /api/projects/:projectId/tasks/:number/${route}`, { params: { projectId, number }, body });
  effects.applyDetail(projectId, res.detail);
  effects.showChat(res.chat);
  if (res.result === "queued") effects.notifyQueued(res.chat);
  return res;
}

/** 移す先（いまのままなら null） */
const moveOf = (at: StartAt, carry: boolean): ReserveMoveBody | null =>
  at.newWorktree !== null ? { to: { kind: "new", ...at.newWorktree }, carry } : at.worktreePath !== null ? { to: { kind: "existing", path: at.worktreePath }, carry: false } : null;

/**
 * いまあるチャットに、押したボタン（button）で頼む。at に作業場所があれば、そこへ移してから送る予約に置く（carry = コミットしていない変更も持っていく。
 * draft = 取りやめたらポップオーバーへ戻す内容）。直すボタンは fix-chat、実装後レビューは review-chat（作業場所は選ばせない）、ほかは start-chat
 */
export async function startInChat(
  projectId: number,
  task: TaskSummary,
  button: Pick<StartButton, "kind">,
  chat: Chat,
  text: string,
  at: StartAt,
  opts: { options?: TaskChatOptionsPatch; carry?: boolean; draft?: TaskStartDraft; effects?: FixChatEffects } = {},
): Promise<boolean> {
  const { options, draft, effects } = opts;
  if (button.kind === "review") {
    await reviewInExistingChat(projectId, task.number, chat.id, text, effects, options);
    return true;
  }
  const move = moveOf(at, opts.carry ?? false);
  await askInExistingChat(
    isFixButton(task.state, button.kind) ? "fix-chat" : "start-chat",
    projectId,
    task.number,
    { chat_id: chat.id, text, kind: button.kind, ...(options !== undefined ? { options } : {}), ...(move ? { move, ...(draft ? { draft } : {}) } : {}) },
    effects,
  );
  return true;
}

/** 実装の作業場所の記録を書き換える（状態を問わず。確かめは呼ぶ側。応答の 1 件を入れる） */
export async function setImplWorkplace(projectId: number, number: number, workplace: TaskWorkplace, applyDetail: FixChatEffects["applyDetail"] = putTaskDetail): Promise<void> {
  applyDetail(projectId, await tasksApi("PUT /api/projects/:projectId/tasks/:number/impl-workplace", { params: { projectId, number }, body: workplace }));
}

/**
 * ［実装の作業場所をここにする］: 確かめてから、実装の作業場所の記録を workplace（label はその名前）にする（記録と実際の作業場所がずれたのを人が直す）。
 * 書き換えたかを返す（やめたら false。失敗は投げる）
 */
export async function setImplWorkplaceHere(
  projectId: number,
  number: number,
  workplace: TaskWorkplace,
  label: string,
  fx: { ask?: (options: ConfirmOptions) => Promise<unknown>; applyDetail?: FixChatEffects["applyDetail"] } = {},
): Promise<boolean> {
  const ok = await (fx.ask ?? confirm)({
    title: "実装の作業場所を書き換えますか？",
    message: `実装の作業場所の記録を「${label}」にします。実装後レビューは、この作業場所のチャットに頼めるようになります。`,
    confirmLabel: "書き換える",
  });
  if (!ok) return false;
  await setImplWorkplace(projectId, number, workplace, fx.applyDetail);
  return true;
}
