// 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）で頼む: 新しいチャットで始める（コアが最初の作業の前につなぎ、待ちなら中へ）・
// いまあるチャットに送る（新しいワークツリーへ移してから。待ちなら中へ移してから。作業中なら送信待ちへ）。始めたらチャットを開く
import { TASK_STATE_LABELS } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { startMoveOf } from "@shared/tasks/flow";
import type { ReviewWorkplace } from "@shared/tasks/reviews";
import type { TaskPatch, TaskSummary } from "@shared/tasks/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { addChat, chatTargetName, checkBusyWorkplace, openChat, turnsApi } from "@/features/chat/ui";
import { moveChatWorkplace } from "@/features/workplaceMove/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/**
 * 新しいチャットで始める（at.branch があれば、本体のいまのコミットからそのブランチのワークツリーを作ってそこで。at.worktreePath があれば、
 * いまあるそのワークツリーで = レビューを実行したワークツリーで）。hasGitWorkplace は本体で始めるときに作業中のチャットを確かめるか
 * （Git の作業場所がなければワークツリーを作れない）。始めたかを返す（やめたら false）
 */
export async function startInNewChat(
  projectId: number,
  task: TaskSummary,
  text: string,
  at: { branch: string | null; worktreePath: string | null },
  place: { hasGitWorkplace: boolean; initialBranch: string },
  opts: { fixFindingIds?: number[] } = {},
): Promise<boolean> {
  let target = at.branch;
  // 本体で始めるときは、本体でほかのチャットが作業中なら新しいチャットと同じ設定に従う。
  // 実行したワークツリーで頼むレビューは確かめない（コードは直さずに見るだけなので、実行したチャットが作業中でも並べてよく、
  // 新しいワークツリーへ逃がすと実行した変更が見えなくなる）
  if (target === null && at.worktreePath === null && place.hasGitWorkplace) {
    const choice = await checkBusyWorkplace(projectId, null, { initialBranch: place.initialBranch });
    if (!choice) return false;
    if (choice !== "here") target = choice.branch;
  }
  const body = {
    text,
    ...(target !== null ? { new_worktree_branch: target } : at.worktreePath !== null ? { worktree_path: at.worktreePath } : {}),
    ...(opts.fixFindingIds !== undefined ? { fix_finding_ids: opts.fixFindingIds } : {}),
  };
  const { chat, detail } = await tasksApi("POST /api/projects/:projectId/tasks/:number/new-chat", {
    params: { projectId, number: task.number },
    body,
  });
  putTaskDetail(projectId, detail);
  // 新しいワークツリーを作ったら、ブランチの一覧をすぐ取り直す（チップ・タブの作業場所の色）
  if (target !== null) worktreesStore.invalidate(projectId);
  // 知らせより先に開くので、知っているチャットに入れてから
  addChat(chat);
  openChat(chat);
  return true;
}

/**
 * いまあるチャットに頼む。branch があれば先に新しいワークツリーへ移す（作業場所を移すいつもの確かめ。やめた・移せなかったら送らない）。
 * 確認待ちからの指摘修正（fixFindingIds）は、先に対象と状態を保存してから送る（失敗したら依頼を始めない）。
 * レビュー待ち・レビュー中は、実際の作業場所も合わせて記録する。作業中なら送信待ちに入れる
 */
export async function startInChat(
  projectId: number,
  task: TaskSummary,
  chat: Chat,
  text: string,
  branch: string | null,
  opts: { fixFindingIds?: number[] } = {},
): Promise<boolean> {
  if (branch !== null && !(await moveChatWorkplace(chat, { kind: "new", branch }))) return false;
  const workplace: ReviewWorkplace = chat.worktree_path ? { kind: "worktree", worktree_path: chat.worktree_path } : { kind: "main", worktree_path: null };
  if (opts.fixFindingIds !== undefined) {
    const detail = await tasksApi("PATCH /api/projects/:projectId/tasks/:number", {
      params: { projectId, number: task.number },
      body: { state: "review_fixing", fix_finding_ids: opts.fixFindingIds },
    });
    putTaskDetail(projectId, detail);
  } else {
    const moveTo = startMoveOf(task.state);
    const patch: TaskPatch | null =
      moveTo !== null
        ? { state: moveTo, ...(moveTo === "reviewing" ? { review_workplace: workplace } : {}) }
        : task.state === "reviewing"
          ? { review_workplace: workplace }
          : null;
    if (patch !== null) {
      const ok = await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: patch })
        .then((detail) => {
          putTaskDetail(projectId, detail);
          return true;
        })
        .catch((err) => {
          reportFailure(moveTo ? `タスクを${TASK_STATE_LABELS[moveTo]}にできませんでした` : "レビューの作業場所を記録できませんでした")(err);
          return false;
        });
      if (!ok) return false;
    }
  }
  const sent = await turnsApi.sendMessage(chat.id, { text, options: {}, attachments: [], when: "later" });
  openChat(chat);
  if ("result" in sent && sent.result === "queued") showToast(`${chatTargetName(chat)}の送信待ちに入れました`);
  return true;
}
