// 1 件の画面の頼むボタン（状態ごとの並びと移す先は @shared/tasks/startButtons）で頼む: 新しいチャットで始める（コアが最初の作業の前につなぎ、ボタンの移す先へ移す）・
// いまあるチャットに送る（新しいワークツリーへ移してから。移す・作業を頼まれたチャットを決める・送るはコアのルートが 1 か所でする。作業中なら送信待ちへ）。始めたらチャットを開く
import type { Chat } from "@shared/chat/types";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import { isFixButton, type StartButton } from "@shared/tasks/startButtons";
import type { ProviderId } from "@shared/settings/types";
import type { FixTaskChatResult, ReviewTaskChatResult, StartTaskChatResult, TaskChatOptionsPatch, TaskDetail, TaskSummary } from "@shared/tasks/types";
import type { TaskWorkplace } from "@shared/tasks/workplace";
import type { NewWorktree } from "@shared/foundation/worktreeBase";
import { confirm, type ConfirmOptions } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import type { WorkplaceChoice } from "@/foundation/ui/workplace/workplace";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { addChat, chatTargetName, chatsApi, checkBusyWorkplace, confirmBusyWorkplace, openChat } from "@/features/chat/ui";
import { moveChatWorkplace } from "@/features/workplaceMove/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import type { StartAt } from "./taskStartModel";

export interface StartNewChatEffects {
  checkBusy: typeof checkBusyWorkplace;
  confirmBusy(projectId: number, path: string): Promise<boolean>;
  applyDetail(projectId: number, detail: TaskDetail): void;
  invalidateWorktrees(projectId: number): void;
  registerChat(chat: Chat): void;
  showChat(chat: Chat): void;
}

const DEFAULT_NEW_CHAT_EFFECTS: StartNewChatEffects = {
  checkBusy: checkBusyWorkplace,
  confirmBusy: confirmBusyWorkplace,
  applyDetail: putTaskDetail,
  invalidateWorktrees: (projectId) => worktreesStore.invalidate(projectId),
  registerChat: addChat,
  showChat: openChat,
};

/**
 * 新しいチャットで始める（kind = 押したボタンの頼み方。コアがいまの状態のボタンを確かめて移す。at.branch があれば、本体のいまのコミットからそのブランチの
 * ワークツリーを作ってそこで。at.worktreePath があれば、いまあるそのワークツリーで）。hasGitWorkplace は本体で始めるときに作業中のチャットを確かめるか
 * （checkBusy: false のときは確認せず本体で始める）。confirmWorktree は、いまあるワークツリーで始めるときに作業中のチャットを確かめるか
 * （［実行する］だけ。直し・続き・レビューは確かめない）。始めたかを返す（やめたら false）
 */
export async function startInNewChat(
  projectId: number,
  task: TaskSummary,
  kind: TaskPromptKind,
  text: string,
  at: StartAt,
  place: { hasGitWorkplace: boolean; initialBranch: string },
  opts: { checkBusy?: boolean; confirmWorktree?: boolean; provider?: ProviderId; options?: TaskChatOptionsPatch; effects?: Partial<StartNewChatEffects> } = {},
): Promise<boolean> {
  const fx = { ...DEFAULT_NEW_CHAT_EFFECTS, ...opts.effects };
  let target: NewWorktree | null = at.branch !== null ? { branch: at.branch, base: null } : null;
  // 本体で始めるときは通常は作業中確認を出すが、実装後レビューと、仕様側・設計（文書だけを読み書きする）はそのまま本体で始める
  if (target === null && at.worktreePath === null && place.hasGitWorkplace && opts.checkBusy !== false) {
    const choice = await fx.checkBusy(projectId, null, { initialBranch: place.initialBranch, onExisting: "checkout" });
    if (!choice) return false;
    if (choice !== "here") target = choice;
  }
  if (at.worktreePath !== null && opts.confirmWorktree && !(await fx.confirmBusy(projectId, at.worktreePath))) return false;
  const body = {
    text,
    kind,
    ...(target !== null ? { new_worktree_branch: target.branch, new_worktree_base: target.base } : at.worktreePath !== null ? { worktree_path: at.worktreePath } : {}),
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

/** 確認の状態から、いまあるチャットで直すボタンの修正を始める（コアが状態を移してから送り、送れたときだけ画面を書き換える） */
export async function fixInExistingChat(
  projectId: number,
  number: number,
  chatId: number,
  kind: TaskPromptKind,
  text: string,
  effects: FixChatEffects = DEFAULT_FIX_EFFECTS,
  options?: TaskChatOptionsPatch,
): Promise<FixTaskChatResult> {
  const res = await tasksApi("POST /api/projects/:projectId/tasks/:number/fix-chat", {
    params: { projectId, number },
    body: { chat_id: chatId, text, kind, ...(options !== undefined ? { options } : {}) },
  });
  effects.applyDetail(projectId, res.detail);
  effects.showChat(res.chat);
  if (res.result === "queued") effects.notifyQueued(res.chat);
  return res;
}

/**
 * いまあるチャットに、直すボタンと実装後レビューのほかの頼むボタン（仕様レビュー開始・再レビュー・実行する・［続ける］）で頼む（コアがロックを確かめ、
 * ボタンの移す先へ移し、作業を頼まれたチャットを決めてから送る。送れたときだけ画面を書き換える。断られたらエラーを投げる）
 */
async function askInExistingChat(
  projectId: number,
  number: number,
  chatId: number,
  kind: TaskPromptKind,
  text: string,
  effects: FixChatEffects,
  options?: TaskChatOptionsPatch,
): Promise<StartTaskChatResult> {
  const res = await tasksApi("POST /api/projects/:projectId/tasks/:number/start-chat", {
    params: { projectId, number },
    body: { chat_id: chatId, text, kind, ...(options !== undefined ? { options } : {}) },
  });
  effects.applyDetail(projectId, res.detail);
  effects.showChat(res.chat);
  if (res.result === "queued") effects.notifyQueued(res.chat);
  return res;
}

export interface StartChatEffects {
  /** label = いまあるワークツリーの呼び名（確かめの見出し） */
  moveWorkplace(chat: Chat, place: WorkplaceChoice, label: string | undefined): Promise<boolean>;
  applyDetail(projectId: number, detail: TaskDetail): void;
  showChat(chat: Chat): void;
  notifyQueued(chat: Chat): void;
}

const DEFAULT_START_EFFECTS: StartChatEffects = {
  // いまあるワークツリーは、そこにある実装の続きを頼むために選ぶので、行き先を変えない
  moveWorkplace: (chat, place, label) => moveChatWorkplace(chat, place, label, { keepPlace: true }),
  applyDetail: putTaskDetail,
  showChat: openChat,
  notifyQueued: (chat) => showToast(`${chatTargetName(chat)}の送信待ちに入れました`),
};

/**
 * いまあるチャットに、押したボタン（button）で頼む。at に作業場所があれば、先に新しいワークツリー・いまあるワークツリーへ移す（作業場所を移すいつもの確かめ。
 * worktreeLabel はその見出しに出すワークツリーの呼び名。やめた・移せなかったら送らない）。
 * 直すボタンは fix-chat、実装後レビューは review-chat、ほかは start-chat で、コアがロックを確かめ、状態を移し、作業を頼まれたチャットを決めてから送る
 * （実行する・続けるは頼んだチャットの作業場所を実装の作業場所に記録する。送れたときだけ画面を書き換える）。作業中なら送信待ちに入れる
 */
export async function startInChat(
  projectId: number,
  task: TaskSummary,
  button: Pick<StartButton, "kind">,
  chat: Chat,
  text: string,
  at: StartAt,
  opts: { options?: TaskChatOptionsPatch; worktreeLabel?: string; effects?: Partial<StartChatEffects> } = {},
): Promise<boolean> {
  const fx = { ...DEFAULT_START_EFFECTS, ...opts.effects };
  let targetChat = chat;
  const place: WorkplaceChoice | null = at.branch !== null ? { kind: "new", branch: at.branch, base: null } : at.worktreePath !== null ? { kind: "existing", path: at.worktreePath } : null;
  if (place !== null) {
    if (!(await fx.moveWorkplace(chat, place, opts.worktreeLabel))) return false;
    // moveChatWorkplace は成否のみ返すため、移動後の最新 worktree_path を取得し直してから記録に使う
    targetChat = (await chatsApi.chatDetail(chat.id, { limit: 1 })).chat;
  }
  const effects: FixChatEffects = { applyDetail: fx.applyDetail, showChat: fx.showChat, notifyQueued: fx.notifyQueued };
  if (isFixButton(task.state, button.kind)) await fixInExistingChat(projectId, task.number, targetChat.id, button.kind, text, effects, opts.options);
  else if (button.kind === "review") await reviewInExistingChat(projectId, task.number, targetChat.id, text, effects, opts.options);
  else await askInExistingChat(projectId, task.number, targetChat.id, button.kind, text, effects, opts.options);
  return true;
}

/** 実装の作業場所の記録を書き換える（状態を問わず。確かめは呼ぶ側。応答の 1 件を入れる） */
export async function setImplWorkplace(projectId: number, number: number, workplace: TaskWorkplace, applyDetail: StartChatEffects["applyDetail"] = putTaskDetail): Promise<void> {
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
  fx: { ask?: (options: ConfirmOptions) => Promise<unknown>; applyDetail?: StartChatEffects["applyDetail"] } = {},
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
