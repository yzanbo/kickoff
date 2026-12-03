// 全 GitHub のいちばん上の欄（「自分に関わるもの」「失敗している実行」）の受け口（取り決め @shared/github/contract.ts の githubMineContract。集め方は core/mine.ts）
import { z } from "zod";
import { GITHUB_KINDS } from "@shared/chat/types";
import { githubMineContract } from "@shared/github/contract";
import { activeUserProjectsIn } from "@shared/projects/kinds";
import { implement } from "@/foundation/core/http/implement";
import { projectIdList } from "@/foundation/core/http/zodParts";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import type { GitHubMineSearch } from "@/features/github/core/mine";

const mineQuery = z.object({ kind: z.enum(GITHUB_KINDS), projects: projectIdList });
const failingQuery = z.object({ projects: projectIdList });

export function mineRoutes({ store, mine }: { store: Pick<ChatStoreDeps, "projects">; mine: GitHubMineSearch }) {
  return implement(githubMineContract, {
    context: {},
    "GET /api/github/mine": {
      query: mineQuery,
      // 渡した順のまま、もうない・アーカイブした・共通のプロジェクトは外す（Kickoff のプロジェクトのリポジトリの中だけから集める）
      run: ({ query }) => mine.search(activeUserProjectsIn(query.projects, (id) => store.projects.get(id)), query.kind),
    },
    // 集める範囲は「自分に関わるもの」と同じ
    "GET /api/github/failing-runs": {
      query: failingQuery,
      run: ({ query }) => mine.failingRuns(activeUserProjectsIn(query.projects, (id) => store.projects.get(id))),
    },
  });
}
