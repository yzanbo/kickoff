// AI の設定の HTTP ルート（取り決めは @shared/aiConfig/contract.ts。既定のホスト専用 = この Mac の画面だけ）
import { z } from "zod";
import { aiConfigContract } from "@shared/aiConfig/contract";
import type { Project } from "@shared/projects/types";
import { implement, type Param } from "@/foundation/core/http/implement";
import { workdirQuery } from "@/foundation/core/http/zodParts";
import type { AiConfigService } from "./service";

const configPath = z.string().min(1).max(2000);
const fileQuery = workdirQuery.extend({ path: configPath });
const snapshotQuery = fileQuery.extend({ id: z.string().min(1).max(200) });

export function aiConfigRoutes({ projectParam, service }: { projectParam: Param<Project>; service: AiConfigService }) {
  return implement(aiConfigContract, {
    context: { projectId: projectParam },
    "GET /api/projects/:projectId/ai-config/list": {
      query: workdirQuery,
      run: ({ projectId, workdir, query }) => service.list(projectId, workdir, query.worktree ?? null),
    },
    "GET /api/projects/:projectId/ai-config/file": {
      query: fileQuery,
      run: ({ projectId, workdir, query }) => service.readFile(projectId, workdir, query.worktree ?? null, query.path),
    },
    "PUT /api/projects/:projectId/ai-config/file": {
      query: workdirQuery,
      body: z.object({
        path: configPath,
        content: z.string().max(2_000_000),
        base_hash: z.string().max(100).nullable(),
        base_content: z.string().max(2_000_000).optional(),
      }),
      run: ({ projectId, workdir, query, body }) => service.writeFile(projectId, workdir, query.worktree ?? null, body),
    },
    "POST /api/projects/:projectId/ai-config/create": {
      query: workdirQuery,
      body: z.object({ path: configPath, folder_name: z.string().min(1).max(200).optional() }),
      run: ({ projectId, workdir, query, body }) => service.createFile(projectId, workdir, query.worktree ?? null, body),
    },
    "DELETE /api/projects/:projectId/ai-config/file": {
      query: fileQuery,
      run: ({ projectId, workdir, query }) => service.deleteFile(projectId, workdir, query.worktree ?? null, query.path),
    },
    "GET /api/projects/:projectId/ai-config/snapshots": {
      query: fileQuery,
      run: async ({ projectId, workdir, query }) => ({ snapshots: await service.listSnapshots(projectId, workdir, query.worktree ?? null, query.path) }),
    },
    "GET /api/projects/:projectId/ai-config/snapshot": {
      query: snapshotQuery,
      run: ({ projectId, workdir, query }) => service.readSnapshot(projectId, workdir, query.worktree ?? null, query.path, query.id),
    },
    "POST /api/projects/:projectId/ai-config/restore": {
      query: workdirQuery,
      body: z.object({ path: configPath, id: z.string().min(1).max(200) }),
      run: ({ projectId, workdir, query, body }) => service.restoreSnapshot(projectId, workdir, query.worktree ?? null, body.path, body.id),
    },
  });
}
