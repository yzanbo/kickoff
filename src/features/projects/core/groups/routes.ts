// プロジェクトのグループのルート（取り決めは @shared/projects/groupContract.ts、手順は service.ts）
import { z } from "zod";
import { projectGroupContract } from "@shared/projects/groupContract";
import { PROJECT_GROUP_NAME_MAX } from "@shared/projects/groups";
import { idParam, implement } from "@/foundation/core/http/implement";
import { applyLegacyTagOrder } from "./legacyTags";
import { createProjectGroup, deleteProjectGroup, PROJECT_GROUP_NOT_FOUND, renameProjectGroup, reorderProjectGroups, type ProjectGroupsCtx } from "./service";

const groupName = z.string().trim().min(1).max(PROJECT_GROUP_NAME_MAX);

export function projectGroupRoutes(ctx: ProjectGroupsCtx) {
  return implement(projectGroupContract, {
    context: { groupId: idParam((id) => ctx.groups.get(id), PROJECT_GROUP_NOT_FOUND) },
    "GET /api/project-groups": { run: () => ctx.groups.layout() },
    "POST /api/project-groups": { body: z.object({ name: groupName, project_id: z.number().int().optional() }), run: ({ body }) => createProjectGroup(ctx, body.name, body.project_id) },
    "PATCH /api/project-groups/:groupId": { body: z.object({ name: groupName }), run: ({ groupId, body }) => renameProjectGroup(ctx, groupId, body.name) },
    "DELETE /api/project-groups/:groupId": { body: z.object({ choices: z.record(z.string().max(100), z.unknown()) }), run: ({ groupId, body }) => deleteProjectGroup(ctx, groupId, body.choices) },
    "PUT /api/project-groups/order": { body: z.object({ order: z.array(z.number().int().nullable()).max(500) }), run: ({ body }) => reorderProjectGroups(ctx, body.order) },
    "POST /api/project-groups/legacy-order": { body: z.object({ order: z.array(z.number().int()).max(500) }), run: ({ body }) => applyLegacyTagOrder(ctx, body.order) },
  });
}
