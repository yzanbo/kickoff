import { useState } from "react";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { ProposalAnswer } from "@shared/tasks/contract";
import type { TaskProposal } from "@shared/tasks/types";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";
import { useActionButton } from "@/features/chat/ui";
import { confirmRemoveWorktree } from "@/features/worktrees/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { forgetTaskProposal, isGone, putTaskProposal, updateTaskDetail } from "@/features/tasks/ui/stores";
import { asksReason, closesTask, reasonDraftOf, withProposal } from "./proposalModel";

/** 押した・しないの応答を店に入れる（チャットのカードと、開いている 1 件の画面のカードを知らせを待たずに直す。一覧の印・状態は知らせ tasks で直る） */
function putAnswered(p: TaskProposal): void {
  putTaskProposal(p);
  if (p.task_number !== null) updateTaskDetail(p.project_id, p.task_number, (detail) => withProposal(detail, p));
}

const params = (p: TaskProposal) => ({ projectId: p.project_id, proposalId: p.id });

/** 押した・しないを送る（もうない確かめなら、失敗のダイアログを出さずにカードを「もうありません」にする） */
const answerWith = (p: TaskProposal, send: () => Promise<TaskProposal>): Promise<void> =>
  send().then(putAnswered, (e: unknown) => {
    if (!isGone(e)) throw e;
    forgetTaskProposal(p.id);
  });

/**
 * 確かめのカードの状態と操作: 取消の理由（AI の下書きから。空なら押せない）・「つないだチャットもアーカイブする」（はじめは外れている）・
 * 押す（［〜にする］）・しない・ワークツリーを消す（いつものワークツリーを消すダイアログ）。押している間は押せず、失敗はダイアログで知らせる
 */
export function useProposalCard(p: TaskProposal) {
  const [reason, setReason] = useState(() => reasonDraftOf(p));
  const [archive, setArchive] = useState(false);
  const action = useActionButton();
  const answer = (): ProposalAnswer => ({
    ...(asksReason(p) ? { cancel_reason: reason.trim() } : {}),
    ...(closesTask(p) && archive ? { archive_chats: true } : {}),
  });
  return {
    reason,
    setReason,
    archive,
    setArchive,
    /** 押した・しないを送っている */
    busy: action.pending("answer"),
    accept: () =>
      action.press("answer", () => answerWith(p, () => tasksApi("POST /api/projects/:projectId/task-proposals/:proposalId/accept", { params: params(p), body: answer() })), "確かめを押せませんでした"),
    reject: () => action.press("answer", () => answerWith(p, () => tasksApi("POST /api/projects/:projectId/task-proposals/:proposalId/reject", { params: params(p) })), "確かめを閉じられませんでした"),
    /** ワークツリーを消している（確かめのダイアログを出している間も） */
    removing: (w: GitWorktree) => action.pending(`worktree:${w.path}`),
    removeWorktree: (w: GitWorktree) =>
      action.press(`worktree:${w.path}`, () => confirmRemoveWorktree(p.project_id, w, worktreeLabel(w)), "ワークツリーを消せませんでした"),
  };
}

export type ProposalCardState = ReturnType<typeof useProposalCard>;
