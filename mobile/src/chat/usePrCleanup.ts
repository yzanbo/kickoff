// 片付けのボトムシートの材料（消す前の確かめと、ワークツリーの実行環境）を本体から読む。読めなければ確かめなしで出す（パソコンのダイアログと同じ）
import { useEffect, useState } from "react";
import type { Chat } from "@shared/chat/types";
import type { WorktreePrNotice, WorktreeRemovalInfo } from "@shared/git/types";
import type { WorktreeEnv } from "@shared/worktrees/envTypes";
import type { HostSession } from "../state/hostSession";

export interface PrCleanupFacts {
  info: WorktreeRemovalInfo | null;
  env: WorktreeEnv | null;
  /** アーカイブ済みのチャット（その下の、固定した子孫をたどるため。読めなければ空） */
  archived: readonly Chat[];
  loading: boolean;
}

export function usePrCleanupFacts(session: HostSession | null, notice: WorktreePrNotice): PrCleanupFacts {
  const [facts, setFacts] = useState<PrCleanupFacts>({ info: null, env: null, archived: [], loading: true });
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
      api("GET /api/chats", { query: { archived: "1" } }).catch(() => []),
    ]).then(([info, env, archived]) => live && setFacts({ info, env, archived, loading: false }));
    return () => {
      live = false;
    };
  }, [session, projectId, worktree]);
  return facts;
}
