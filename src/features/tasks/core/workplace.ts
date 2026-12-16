// タスクの実装作業場所の解決（タスク DB 記録の検証・未記録の過去タスク向け補完・ワークツリー一覧の取得）
import type { ChatEventDataOf } from "@shared/chat/chatEvent";
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { Project } from "@shared/projects/types";
import { resolveImplWorkplace, type ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import type { TaskRow } from "./db/tasks";

export interface TaskWorkplaceResolverDeps {
  /** タスクに直結されたチャット ID 一覧（アーカイブ済みを含む） */
  directChatIdsOf(taskId: number): number[];
  chatOf(chatId: number): Chat | undefined;
  workplaceMoves(chatId: number): { id: number; data: ChatEventDataOf<"workplace_moved"> }[];
  /** プロジェクトのワークツリー一覧取得（テスト時はモック注入可能、既定は listWorktrees） */
  listWorktrees?(repoPath: string, opts: { fresh: boolean }): Promise<GitWorktree[]>;
}

/** チャットの直近の workplace_moved イベント理由（最大 id）を返す */
function latestMoveReason(moves: readonly { id: number; data: ChatEventDataOf<"workplace_moved"> }[]): string | null {
  if (moves.length === 0) return null;
  let latest = moves[0]!;
  for (const m of moves) if (m.id > latest.id) latest = m;
  return latest.data.reason;
}

/** Git 非対応プロジェクトや未初期化リポジトリでは空配列を返す */
async function safeListWorktrees(
  repoPath: string,
  loader: (repo: string, opts: { fresh: boolean }) => Promise<GitWorktree[]>,
  fresh: boolean,
): Promise<GitWorktree[]> {
  if (!repoPath) return [];
  try {
    return await loader(repoPath, { fresh });
  } catch {
    return [];
  }
}

export function createTaskWorkplaceResolver(deps: TaskWorkplaceResolverDeps) {
  const loader = deps.listWorktrees ?? ((repo, opts) => listWorktrees(repo, opts));
  return {
    /** タスクの実装作業場所を解決する（詳細表示・送信前チェックでは削除直後も即検知できるよう fresh: true を既定にする） */
    async resolve(project: Project, task: TaskRow, { fresh = true }: { fresh?: boolean } = {}): Promise<ImplWorkplaceResolution> {
      const directChats: Chat[] = [];
      if (task.impl_workplace_kind === null) {
        for (const id of deps.directChatIdsOf(task.id)) {
          const c = deps.chatOf(id);
          if (c && c.project_id === project.id) directChats.push(c);
        }
      }
      const needsWorktrees =
        task.impl_workplace_kind === "worktree" || (task.impl_workplace_kind === null && directChats.some((c) => c.worktree_path !== null));
      const worktrees = needsWorktrees ? await safeListWorktrees(project.repo_path, loader, fresh) : [];
      return resolveImplWorkplace({
        recorded: task,
        directChats,
        worktrees,
        latestMoveReasonOf: (chatId) => latestMoveReason(deps.workplaceMoves(chatId)),
      });
    },
  };
}
