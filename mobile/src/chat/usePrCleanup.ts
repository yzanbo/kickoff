// 片付けのボトムシートの材料（消す前の確かめと、ワークツリーの実行環境）を本体から読む。読めなければ確かめなしで出す（パソコンのダイアログと同じ）
import { useEffect, useState } from "react";
import type { WorktreePrNotice, WorktreeRemovalInfo } from "@shared/git/types";
import type { WorktreeEnv } from "@shared/worktrees/envTypes";
import type { HostSession } from "../state/hostSession";

export interface PrCleanupFacts {
  info: WorktreeRemovalInfo | null;
  env: WorktreeEnv | null;
  loading: boolean;
}

export function usePrCleanupFacts(session: HostSession | null, notice: WorktreePrNotice): PrCleanupFacts {
  const [facts, setFacts] = useState<PrCleanupFacts>({ info: null, env: null, loading: true });
  const { project_id: projectId, worktree } = notice;
  useEffect(() => {
    if (!session) return;
    let live = true;
    const { api } = session.client;
    const params = { projectId };
    void Promise.all([
      api("GET /api/projects/:projectId/git/worktrees/info", { params, query: { path: worktree } }).catch(() => null),
      api("GET /api/projects/:projectId/git/worktrees", { params }).then(
        (list) => list.find((w) => w.path === worktree)?.env ?? null,
        () => null,
      ),
    ]).then(([info, env]) => live && setFacts({ info, env, loading: false }));
    return () => {
      live = false;
    };
  }, [session, projectId, worktree]);
  return facts;
}
