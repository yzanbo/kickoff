// タスク詳細の［実装後レビューを頼む］と実装後レビュー中の［続ける］の送信先候補・初期選択・新しいチャットの作業場所の計算
import type { Chat } from "@shared/chat/types";
import { folderName } from "@shared/chat/workplaceBoundaries";
import type { GitWorktree } from "@shared/foundation/workplace";
import { implWorkplaceUnavailableMessage, matchesImplWorkplace, type ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { ancestorsOf, byActive } from "@/features/chat/ui";
import { taskWorktreeLabel, type StartTarget } from "./taskStartModel";

/** レビュー先候補 1 件の表示・選択可否情報 */
export interface ReviewChatCandidate {
  chat: Chat;
  workplaceLabel: string;
  disabled: boolean;
  disabledReason: string | null;
}

/** チャットが動いている作業場所の表示ラベル（本体 / フォルダ名 · ブランチ名） */
export function chatWorkplaceLabel(chat: Pick<Chat, "worktree_path" | "branch">, worktrees: readonly GitWorktree[] | undefined): string {
  if (chat.worktree_path === null) return "本体";
  const wt = worktrees?.find((w) => w.path === chat.worktree_path);
  if (wt) return taskWorktreeLabel(wt);
  return chat.branch ? `${folderName(chat.worktree_path)} · ${chat.branch}` : folderName(chat.worktree_path);
}

/** 継承元（最も近い非 inherited の祖先）が同じタスクの直結チャットかどうか（file チャットとその子孫を除外する） */
function isDirectOriginChat(chat: Chat, taskNumber: number, allById: ReadonlyMap<number, Chat>): boolean {
  if (chat.archived_at !== null) return false;
  if (chat.task?.number !== taskNumber) return false;
  if (chat.task.link === "file" || chat.note_path !== null) return false;
  if (chat.task.link === "direct") return true;
  const origin = ancestorsOf(chat, (id) => allById.get(id)).findLast((a) => a.task?.link !== "inherited");
  return origin !== undefined && origin.task?.number === taskNumber && origin.task.link === "direct" && origin.note_path === null;
}

/**
 * レビューの送信先に表示する既存チャット候補（最後に動いた順）。
 * 同じタスクの直結チャットおよび直結由来の inherited 子・孫チャットを含み、アーカイブ済み・別タスク・file チャットとその子孫を除く。
 * 実装した作業場所と異なるチャットは選択不可・理由付きで返す
 */
export function reviewChatCandidatesOf(
  chats: readonly Chat[],
  taskNumber: number,
  impl: ImplWorkplaceResolution,
  worktrees: readonly GitWorktree[] | undefined,
): ReviewChatCandidate[] {
  const allById = new Map(chats.map((c) => [c.id, c]));
  return chats
    .filter((c) => isDirectOriginChat(c, taskNumber, allById))
    .sort(byActive)
    .map((chat) => {
      const workplaceLabel = chatWorkplaceLabel(chat, worktrees);
      if (impl.kind === "unavailable") {
        return { chat, workplaceLabel, disabled: true, disabledReason: null };
      }
      const matched = matchesImplWorkplace(chat, impl);
      return {
        chat,
        workplaceLabel,
        disabled: !matched,
        disabledReason: matched ? null : "実装した作業場所と異なるため選べません",
      };
    });
}

/** レビューの初期選択・再解決（選んでいた候補が有効ならそれ、無効・除外なら選べる先頭、なければ新しいチャット） */
export function reviewTargetOf(picked: StartTarget | null, candidates: readonly ReviewChatCandidate[]): StartTarget {
  if (picked === "new") return "new";
  if (picked !== null && candidates.some((c) => c.chat.id === picked && !c.disabled)) return picked;
  return candidates.find((c) => !c.disabled)?.chat.id ?? "new";
}

/** レビューを「新しいチャットで始める」ときの作業場所と開始可否 */
export interface ReviewNewChatWorkplace {
  canStart: boolean;
  worktreePath: string | null;
  label: string | null;
  unavailableReason: string | null;
}

/** 実装作業場所から、新しいレビュー用チャットの作業場所と開始不能理由を求める */
export function reviewNewChatWorkplaceOf(
  impl: ImplWorkplaceResolution,
  worktrees: readonly GitWorktree[] | undefined,
): ReviewNewChatWorkplace {
  if (impl.kind === "unavailable") {
    return { canStart: false, worktreePath: null, label: null, unavailableReason: implWorkplaceUnavailableMessage(impl.reason) };
  }
  if (impl.kind === "main") {
    return { canStart: true, worktreePath: null, label: "本体", unavailableReason: null };
  }
  const found = worktrees?.find((w) => w.path === impl.worktree_path);
  const label = found
    ? taskWorktreeLabel(found)
    : impl.branch
      ? `${folderName(impl.worktree_path)} · ${impl.branch}`
      : folderName(impl.worktree_path);
  return { canStart: true, worktreePath: impl.worktree_path, label, unavailableReason: null };
}
