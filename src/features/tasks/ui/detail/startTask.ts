// 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）で頼む: 新しいチャットで始める（コアが最初の作業の前につなぎ、待ちなら中へ）・
// いまあるチャットに送る（新しいワークツリーへ移してから。待ちなら中へ移してから。作業中なら送信待ちへ）。始めたらチャットを開く
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { canAskReview, startMoveOf } from "@shared/tasks/flow";
import type { ProviderId } from "@shared/settings/types";
import type { FixTaskChatResult, ReviewTaskChatResult, TaskChatOptionsPatch, TaskDetail, TaskPatch, TaskSummary } from "@shared/tasks/types";
import { workplaceOfChat } from "@shared/tasks/workplace";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { addChat, chatTargetName, chatsApi, checkBusyWorkplace, openChat, turnsApi } from "@/features/chat/ui";
import { moveChatWorkplace } from "@/features/workplaceMove/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

export interface StartNewChatEffects {
  checkBusy(projectId: number, path: string | null, opts: { initialBranch: string }): Promise<"here" | { branch: string } | null>;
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
 * 新しいチャットで始める（at.branch があれば、本体のいまのコミットからそのブランチのワークツリーを作ってそこで。at.worktreePath があれば、
 * いまあるそのワークツリーで）。hasGitWorkplace は本体で始めるときに作業中のチャットを確かめるか（checkBusy: false のときは確認せず本体で始める）。
 * 始めたかを返す（やめたら false）
 */
export async function startInNewChat(
  projectId: number,
  task: TaskSummary,
  text: string,
  at: { branch: string | null; worktreePath: string | null },
  place: { hasGitWorkplace: boolean; initialBranch: string },
  opts: { fixFindingIds?: number[]; checkBusy?: boolean; provider?: ProviderId; options?: TaskChatOptionsPatch; effects?: Partial<StartNewChatEffects> } = {},
): Promise<boolean> {
  const fx = { ...DEFAULT_NEW_CHAT_EFFECTS, ...opts.effects };
  let target = at.branch;
  // 本体で始めるときは通常は作業中確認を出すが、本体実装タスクのレビュー新規チャットではそのまま本体で始める
  if (target === null && at.worktreePath === null && place.hasGitWorkplace && opts.checkBusy !== false) {
    const choice = await fx.checkBusy(projectId, null, { initialBranch: place.initialBranch });
    if (!choice) return false;
    if (choice !== "here") target = choice.branch;
  }
  const body = {
    text,
    ...(target !== null ? { new_worktree_branch: target } : at.worktreePath !== null ? { worktree_path: at.worktreePath } : {}),
    ...(opts.fixFindingIds !== undefined ? { fix_finding_ids: opts.fixFindingIds } : {}),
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

/** 既存チャットへレビュー依頼を送る（コアが待機・即時判定と待機中の状態保持を一貫して行う） */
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

/** 実装後レビュー確認から既存チャットで修正を開始する（状態・対象記録・送信を一貫処理し、成功後だけ画面状態を更新する） */
export async function fixInExistingChat(
  projectId: number,
  number: number,
  chatId: number,
  text: string,
  fixFindingIds: number[],
  effects: FixChatEffects = DEFAULT_FIX_EFFECTS,
  options?: TaskChatOptionsPatch,
): Promise<FixTaskChatResult> {
  const res = await tasksApi("POST /api/projects/:projectId/tasks/:number/fix-chat", {
    params: { projectId, number },
    body: { chat_id: chatId, text, fix_finding_ids: fixFindingIds, ...(options !== undefined ? { options } : {}) },
  });
  effects.applyDetail(projectId, res.detail);
  effects.showChat(res.chat);
  if (res.result === "queued") effects.notifyQueued(res.chat);
  return res;
}

export interface StartChatEffects {
  moveWorkplace(chat: Chat, branch: string): Promise<boolean>;
  applyDetail(projectId: number, detail: TaskDetail): void;
  showChat(chat: Chat): void;
  notifyQueued(chat: Chat): void;
  onFailure(title: string): (err: unknown) => void;
}

const DEFAULT_START_EFFECTS: StartChatEffects = {
  moveWorkplace: (chat, branch) => moveChatWorkplace(chat, { kind: "new", branch }),
  applyDetail: putTaskDetail,
  showChat: openChat,
  notifyQueued: (chat) => showToast(`${chatTargetName(chat)}の送信待ちに入れました`),
  onFailure: reportFailure,
};

/**
 * いまあるチャットに頼む。branch があれば先に新しいワークツリーへ移す（作業場所を移すいつもの確かめ。やめた・移せなかったら送らない）。
 * 実装後レビュー確認からの指摘修正（fixFindingIds）は、送信成功後にだけストアと画面を書き換え、失敗時は実装後レビュー確認へ留まる。
 * 実装待ち・実装中・実装後レビュー修正中は実装作業場所、実装後レビュー待ち・実装後レビュー修正済み・実装後レビュー中はレビュー作業場所も合わせて記録する。
 * 作業中なら送信待ちに入れる
 */
export async function startInChat(
  projectId: number,
  task: TaskSummary,
  chat: Chat,
  text: string,
  branch: string | null,
  opts: { fixFindingIds?: number[]; options?: TaskChatOptionsPatch; effects?: Partial<StartChatEffects> } = {},
): Promise<boolean> {
  const fx = { ...DEFAULT_START_EFFECTS, ...opts.effects };
  let targetChat = chat;
  if (branch !== null) {
    if (!(await fx.moveWorkplace(chat, branch))) return false;
    // moveChatWorkplace は成否のみ返すため、移動後の最新 worktree_path を取得し直してから記録に使う
    targetChat = (await chatsApi.chatDetail(chat.id, { limit: 1 })).chat;
  }
  if (opts.fixFindingIds !== undefined) {
    await fixInExistingChat(
      projectId,
      task.number,
      targetChat.id,
      text,
      opts.fixFindingIds,
      {
        applyDetail: fx.applyDetail,
        showChat: fx.showChat,
        notifyQueued: fx.notifyQueued,
      },
      opts.options,
    );
    return true;
  }
  if (canAskReview(task.state)) {
    await reviewInExistingChat(
      projectId,
      task.number,
      targetChat.id,
      text,
      {
        applyDetail: fx.applyDetail,
        showChat: fx.showChat,
        notifyQueued: fx.notifyQueued,
      },
      opts.options,
    );
    return true;
  }
  const workplace = workplaceOfChat(targetChat);
  const moveTo = startMoveOf(task.state);
  const recordsImpl = task.state === "impl_waiting" || task.state === "implementing" || task.state === "impl_review_fixing";
  const patch: TaskPatch | null =
    moveTo !== null
      ? { state: moveTo, via: "start", ...(moveTo === "implementing" ? { impl_workplace: workplace } : {}) }
      : recordsImpl
        ? { impl_workplace: workplace }
        : null;
  if (patch !== null) {
    const ok = await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: patch })
      .then((detail) => {
        fx.applyDetail(projectId, detail);
        return true;
      })
      .catch((err) => {
        fx.onFailure(moveTo ? `タスクを${TASK_STATE_LABELS[moveTo]}にできませんでした` : "実装の作業場所を記録できませんでした")(err);
        return false;
      });
    if (!ok) return false;
  }
  const sent = await turnsApi.sendMessage(targetChat.id, { text, options: opts.options ?? {}, attachments: [], when: "later" });
  fx.showChat(targetChat);
  if ("result" in sent && sent.result === "queued") fx.notifyQueued(targetChat);
  return true;
}
