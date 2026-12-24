// 完了待ちのルート（取り決めは @shared/tasks/contract.ts の taskWaitsContract）
import { z } from "zod";
import type { Project } from "@shared/projects/types";
import { taskWaitsContract } from "@shared/tasks/contract";
import { TASK_WAIT_REASON_MAX } from "@shared/tasks/waits";
import { implement, type Param } from "@/foundation/core/http/implement";
import { parseId } from "@/foundation/core/http/input";
import type { TaskEdits } from "./edits";
import type { TaskService } from "./service";

const id = z.number().int().positive();
const reason = z.string().max(TASK_WAIT_REASON_MAX).nullable();
/** 1 回に送れる数（待つ相手は手で選ぶので、これより多くはならない） */
const MAX_ITEMS = 200;

const waitsBodySchema = z.object({
  add: z.array(z.object({ number: id, reason })).max(MAX_ITEMS),
  remove: z.array(id).max(MAX_ITEMS),
  reasons: z.array(z.object({ id, reason })).max(MAX_ITEMS),
});

export function taskWaitRoutes(d: { projectParam: Param<Project>; service: TaskService; edits: Pick<TaskEdits, "waits"> }) {
  return implement(taskWaitsContract, {
    context: { projectId: d.projectParam, number: { parse: parseId } },
    "POST /api/projects/:projectId/tasks/:number/waits": {
      body: waitsBodySchema,
      run: async ({ projectId, number, body }) => {
        await d.edits.waits.apply(projectId, number, body, "user");
        return d.service.detail(projectId, number);
      },
    },
    "DELETE /api/projects/:projectId/tasks/:number/waits-ended": { run: ({ projectId, number }) => d.edits.waits.seen(projectId, number) },
  });
}
