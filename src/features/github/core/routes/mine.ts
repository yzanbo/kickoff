// 全 GitHub の「自分に関わるもの」の受け口（取り決め @shared/github/contract.ts の githubMineContract。集め方は core/mine.ts）
import { z } from "zod";
import { GITHUB_KINDS } from "@shared/chat/types";
import { githubMineContract } from "@shared/github/contract";
import { isActiveUserProject } from "@shared/projects/kinds";
import type { Project } from "@shared/projects/types";
import { implement } from "@/foundation/core/http/implement";
import type { ChatStoreDeps } from "@/features/chat/core/index";
import type { GitHubMineSearch } from "@/features/github/core/mine";

const mineQuery = z.object({
  kind: z.enum(GITHUB_KINDS),
  projects: z
    .string()
    .max(4000)
    .regex(/^\d+(,\d+)*$/, "プロジェクトの指定が正しくありません"),
});

export function mineRoutes({ store, mine }: { store: Pick<ChatStoreDeps, "projects">; mine: GitHubMineSearch }) {
  return implement(githubMineContract, {
    context: {},
    "GET /api/github/mine": {
      query: mineQuery,
      // 渡した順のまま、もうない・アーカイブした・共通のプロジェクトは外す（Kickoff のプロジェクトのリポジトリの中だけから集める）
      run: ({ query }) => {
        const projects = query.projects.split(",").flatMap((id): Project[] => {
          const project = store.projects.get(Number(id));
          return project && isActiveUserProject(project) ? [project] : [];
        });
        return mine.search(projects, query.kind);
      },
    },
  });
}
