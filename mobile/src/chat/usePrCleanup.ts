// 片付けのボトムシートの材料（消す前の確かめと、ワークツリーの実行環境）を本体から読む。読めなければ確かめなしで出す（パソコンのダイアログと同じ）
import type { Chat } from "@shared/chat/types";
import type { WorktreePrNotice, WorktreeRemovalInfo } from "@shared/git/types";
import type { WorktreeEnv } from "@shared/worktrees/envTypes";
import type { HostSession } from "../state/hostSession";
import { useHostQuery } from "../state/useHostQuery";

export interface PrCleanupFacts {
  info: WorktreeRemovalInfo | null;
  env: WorktreeEnv | null;
  /** アーカイブ済みのチャット（その下の、固定した子孫をたどるため。読めなければ空） */
  archived: readonly Chat[];
  loading: boolean;
}

const NO_FACTS: Omit<PrCleanupFacts, "loading"> = { info: null, env: null, archived: [] };

export function usePrCleanupFacts(session: HostSession | null, notice: WorktreePrNotice): PrCleanupFacts {
  const { project_id: projectId, worktree } = notice;
  const { data, loaded } = useHostQuery<Omit<PrCleanupFacts, "loading">>(
    session,
    [projectId, worktree],
    async ({ api }) => {
      const params = { projectId };
      const [info, env, archived] = await Promise.all([
        api("GET /api/projects/:projectId/git/worktrees/info", { params, query: { path: worktree } }).catch(() => null),
        api("GET /api/projects/:projectId/git/worktrees", { params }).then(
          (list) => list.find((w) => w.path === worktree)?.env ?? null,
          () => null,
        ),
        api("GET /api/chats", { query: { archived: "1" } }).catch(() => []),
      ]);
      return { info, env, archived };
    },
    { initial: NO_FACTS, when: "now" },
  );
  return { ...data, loading: !loaded };
}
