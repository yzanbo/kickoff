// ⌘K の PR・Issue・CI の実行のルート（取り決め @shared/github/contract.ts の githubPaletteContract。PR・Issue は core/palette.ts、CI の実行は core/ci.ts）
import { z } from "zod";
import { GITHUB_KINDS } from "@shared/chat/types";
import { CI_PALETTE_PAGES } from "@shared/github/ciTypes";
import { githubPaletteContract } from "@shared/github/contract";
import type { Project } from "@shared/projects/types";
import { implement, type Param } from "@/foundation/core/http/implement";
import type { CiService } from "@/features/github/core/ci";
import { findItems, lookupItems, seenItems, type GitHubItemRef } from "@/features/github/core/palette";
import type { GitHubService } from "@/features/github/core/service";

/** 一度に引く数（⌘K の最近開いたものを出せる数） */
const LOOKUP_MAX = 20;

const findQuery = z.object({ kind: z.enum(GITHUB_KINDS), q: z.string().max(500), cursor: z.string().max(500).optional() });
/** 「pr:12,issue:5」 */
const refsQuery = z.object({
  refs: z
    .string()
    .max(2000)
    .regex(/^(?:pr|issue):\d{1,9}(?:,(?:pr|issue):\d{1,9})*$/, "番号の指定が正しくありません"),
});
const pageQuery = z.object({ page: z.coerce.number().int().min(1).max(CI_PALETTE_PAGES) });
/** 「12,34」 */
const idsQuery = z.object({
  ids: z
    .string()
    .max(2000)
    .regex(/^\d{1,15}(?:,\d{1,15})*$/, "実行の指定が正しくありません"),
});

/** 「pr:12,issue:5」→ 引くもの（同じものは 1 つ。LOOKUP_MAX まで） */
const refsOf = (text: string): GitHubItemRef[] =>
  [...new Set(text.split(","))].slice(0, LOOKUP_MAX).map((part) => {
    const [kind, number] = part.split(":");
    return { kind: kind === "pr" ? "pr" : "issue", number: Number(number) };
  });

const idsOf = (text: string): number[] => [...new Set(text.split(",").map(Number))].slice(0, LOOKUP_MAX);

export function paletteRoutes({ github, ci, projectParam }: { github: GitHubService; ci: CiService; projectParam: Param<Project> }) {
  return implement(githubPaletteContract, {
    context: { projectId: projectParam },
    "GET /api/projects/:projectId/github/seen": {
      run: ({ projectId: project }) => seenItems(github, project),
    },
    "GET /api/projects/:projectId/github/find": {
      query: findQuery,
      run: ({ projectId: project, query }) => findItems(github, project, query.kind, query.q, query.cursor ?? null),
    },
    "GET /api/projects/:projectId/github/lookup": {
      query: refsQuery,
      run: async ({ projectId: project, query }) => ({ items: await lookupItems(github, project, refsOf(query.refs)) }),
    },
    "GET /api/projects/:projectId/ci/seen": {
      run: ({ projectId: project }) => ci.seenRuns(project),
    },
    "GET /api/projects/:projectId/ci/pages": {
      query: pageQuery,
      run: ({ projectId: project, query }) => ci.runsPage(project, query.page),
    },
    "GET /api/projects/:projectId/ci/lookup": {
      query: idsQuery,
      run: async ({ projectId: project, query }) => ({ runs: await ci.lookupRuns(project, idsOf(query.ids)) }),
    },
  });
}
