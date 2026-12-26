// タスクの置き場をいま使えないプロジェクトの守り（理由は上の機能が登録する）。置き場に触るもの・AI に頼むものを断り、DB だけを変える人の操作
// （ステップの ☑・状態・指摘など）は断らない。AI の書き込みは全部断る（aiTaskBase.ts の writeTarget）
import type { RouteKey } from "@shared/foundation/contract";
import type { Project } from "@shared/projects/types";
import type { taskContract } from "@shared/tasks/contract";
import { Conflict } from "@/foundation/core/errors";
import type { ImplementedRoutes } from "@/foundation/core/http/implement";

/** いま使えない理由（使えるなら null） */
export type TaskProjectHold = (projectId: number) => string | null;

type ChangingRoute = Exclude<RouteKey<typeof taskContract>, `GET ${string}`>;

/** 変えるルートごとに、使えないときに断るか（関数は、送られた本文で決めるもの）。ルートを足したら、ここに書くまで型検査で落ちる */
const HELD_ROUTES: Record<ChangingRoute, boolean | ((body: unknown) => boolean)> = {
  "POST /api/projects/:projectId/tasks": true,
  // 名前を変えるとフォルダの名前も変わる
  "PATCH /api/projects/:projectId/tasks/:number": (body) => (body as { name?: string }).name !== undefined,
  "POST /api/projects/:projectId/tasks/:number/cleanup": true,
  "DELETE /api/projects/:projectId/tasks/:number/cleanup-notice": false,
  // フォルダが見つからないまま消すと、控えもゴミ箱も通らずに記録だけが消える
  "DELETE /api/projects/:projectId/tasks/:number": true,
  "POST /api/projects/:projectId/tasks/:number/steps": false,
  "PUT /api/projects/:projectId/tasks/:number/steps/order": false,
  "PATCH /api/projects/:projectId/tasks/:number/steps/:stepId": false,
  "DELETE /api/projects/:projectId/tasks/:number/steps/:stepId": false,
  "POST /api/projects/:projectId/tasks/:number/reviews/:reviewId/viewpoints": false,
  "PATCH /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId": false,
  "DELETE /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId": false,
  "POST /api/projects/:projectId/tasks/:number/findings": false,
  "PATCH /api/projects/:projectId/tasks/:number/findings/:findingId": false,
  "PUT /api/projects/:projectId/tasks/:number/findings/selection": false,
  "POST /api/projects/:projectId/tasks/:number/github-links": false,
  "DELETE /api/projects/:projectId/tasks/:number/github-links/:linkId": false,
  "POST /api/projects/:projectId/tasks/:number/refs": false,
  "PATCH /api/projects/:projectId/tasks/:number/refs/:refId": false,
  "DELETE /api/projects/:projectId/tasks/:number/refs/:refId": false,
  "POST /api/projects/:projectId/tasks/:number/chats": false,
  "DELETE /api/projects/:projectId/tasks/:number/chats/:chatId": false,
  "POST /api/projects/:projectId/tasks/:number/new-chat": true,
  "POST /api/projects/:projectId/tasks/:number/fix-chat": true,
  "POST /api/projects/:projectId/tasks/:number/review-chat": true,
  "POST /api/projects/:projectId/tasks/:number/start-chat": true,
  "DELETE /api/projects/:projectId/tasks/:number/start-drafts/:kind": false,
  "PUT /api/projects/:projectId/tasks/:number/impl-workplace": false,
  "POST /api/projects/:projectId/tasks/:number/branch-name": false,
  "PUT /api/projects/:projectId/task-branch-settings": false,
  "PUT /api/projects/:projectId/task-prompts/:kind": false,
  "POST /api/projects/:projectId/task-imports": true,
  "POST /api/projects/:projectId/candidates": true,
  "POST /api/projects/:projectId/candidates/move": true,
  "PATCH /api/projects/:projectId/candidates": true,
  "POST /api/projects/:projectId/candidate-folders": true,
  "PATCH /api/projects/:projectId/candidate-folders": true,
  "POST /api/projects/:projectId/task-proposals/:proposalId/accept": true,
  "POST /api/projects/:projectId/task-proposals/:proposalId/reject": false,
};

export function createProjectHolds() {
  const holds: TaskProjectHold[] = [];
  const reasonOf = (projectId: number): string | null => {
    for (const hold of holds) {
      const reason = hold(projectId);
      if (reason !== null) return reason;
    }
    return null;
  };
  return {
    add: (hold: TaskProjectHold): void => void holds.push(hold),
    reasonOf,
    /** 変えるルートの処理の前に確かめる */
    guard(routes: ImplementedRoutes): ImplementedRoutes {
      return {
        ...routes,
        entries: routes.entries.map((entry) => {
          const held = HELD_ROUTES[entry.key as ChangingRoute] ?? false;
          if (held === false) return entry;
          return {
            ...entry,
            run: (ctx) => {
              const reason = held === true || held(ctx.body) ? reasonOf((ctx.projectId as Project).id) : null;
              if (reason !== null) throw new Conflict(reason);
              return entry.run(ctx);
            },
          };
        }),
      };
    },
  };
}
