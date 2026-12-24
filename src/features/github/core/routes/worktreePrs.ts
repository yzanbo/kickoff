// ワークツリーの PR の知らせのルート（取り決め @shared/worktrees/contract.ts の worktreePrsContract。見張りは core/prWatch.ts）。
// 一覧・ウィンドウに戻ったときの取り直し・確認を閉じた（同じ PR では確認を出し直さない）・スマホで選んだ片付け
import { z } from "zod";
import { CHAT_CLEANUP_ACTIONS } from "@shared/chat/chatCleanup";
import { worktreePrsContract } from "@shared/worktrees/contract";
import { PR_WORKTREE_ACTIONS } from "@shared/worktrees/prNotice";
import type { Project } from "@shared/projects/types";
import { NotFound } from "@/foundation/core/errors";
import { implement, type Param } from "@/foundation/core/http/implement";
import type { WorktreePrWatch } from "@/features/github/core/prWatch";
import type { PrNoticeCleanup } from "@/features/github/core/prCleanup";
import type { ChatStoreDeps } from "@/features/chat/core/index";

/** PR の番号（正の整数でなければ 400） */
const prNumberParam: Param<number> = { parse: (raw) => z.coerce.number().int().positive().parse(raw) };

export function worktreePrRoutes({
  store,
  prWatch,
  cleanup,
  projectParam,
}: {
  store: Pick<ChatStoreDeps, "projects">;
  prWatch: WorktreePrWatch;
  cleanup: PrNoticeCleanup;
  projectParam: Param<Project>;
}) {
  return implement(worktreePrsContract, {
    context: { projectId: projectParam, prNumber: prNumberParam },
    "GET /api/worktree-prs": { run: () => prWatch.list() },
    "POST /api/worktree-prs/refresh": { run: () => prWatch.refresh() },
    // 変わった知らせは SSE で届く
    "POST /api/projects/:projectId/worktree-prs/:prNumber/dismiss": {
      run: ({ projectId: project, prNumber }) => {
        if (!prWatch.list().some((n) => n.project_id === project.id && n.pr.number === prNumber)) throw new NotFound("その PR の知らせはありません");
        prWatch.dismiss(project.id, prNumber);
      },
    },
    // 見張りを切ると、そのプロジェクトの知らせは消える（SSE で届く）
    "POST /api/projects/:projectId/worktree-prs/stop-watching": {
      run: async ({ projectId: project }) => {
        store.projects.update(project.id, { pr_watch: false });
        await prWatch.checkProject(project.id);
      },
    },
    // 確かめて受けたらすぐ返す（片付けと結果の知らせは裏で。失敗も知らせで伝えるので、ここでは待たない）
    "POST /api/projects/:projectId/worktree-prs/:prNumber/cleanup": {
      body: z.object({
        worktree_action: z.enum(PR_WORKTREE_ACTIONS),
        chat_action: z.enum(CHAT_CLEANUP_ACTIONS),
        force: z.boolean(),
        down_volumes: z.boolean(),
        drop_db_connections: z.boolean(),
        close_terminals: z.boolean(),
      }),
      run: ({ projectId: project, prNumber, body }) => {
        void cleanup.start(project, prNumber, body).catch((e: unknown) => console.warn("[github] 片付けを進められません:", e));
        return { ok: true as const };
      },
    },
  });
}
