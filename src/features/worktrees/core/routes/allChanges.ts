// 全変更の数の受け口（取り決め @shared/worktrees/contract.ts の allChangesContract。数え方は core/allChanges.ts）
import { z } from "zod";
import { allChangesContract } from "@shared/worktrees/contract";
import { activeUserProjectsIn } from "@shared/projects/kinds";
import { implement } from "@/foundation/core/http/implement";
import { projectIdList } from "@/foundation/core/http/zodParts";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import type { AllChangesCounter } from "@/features/worktrees/core/allChanges";

export function allChangesRoutes({ store, counter }: { store: Pick<ChatStoreDeps, "projects">; counter: AllChangesCounter }) {
  return implement(allChangesContract, {
    context: {},
    "GET /api/worktree-changes": {
      query: z.object({ projects: projectIdList }),
      // 渡した順のまま、もうない・アーカイブした・共通のプロジェクトは外す（共通は Git の作業場所を持たない）
      run: ({ query }) => counter.count(activeUserProjectsIn(query.projects, (id) => store.projects.get(id))),
    },
  });
}
