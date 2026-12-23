// プロジェクトのグループの取り決め（ルートは src/features/projects/core/groups/routes.ts）。プロジェクトの所属は PATCH /api/projects/:projectId の group_id
import { route, type Contract } from "@shared/foundation/contract";
import type { ProjectGroup, ProjectGroupLayout } from "./groups";

export const projectGroupContract = {
  /** グループの一覧と No Project Group の位置 */
  "GET /api/project-groups": route<never, ProjectGroupLayout>({ access: "device" }),
  /** 作る（いちばん後ろ）。project_id を書けば、そのプロジェクトを作ったグループに入れる。同じ名前があれば 409 */
  "POST /api/project-groups": route<{ name: string; project_id?: number }, ProjectGroup>({ status: 201 }),
  /** 名前を変える（同じ名前があれば 409） */
  "PATCH /api/project-groups/:groupId": route<{ name: string }, ProjectGroup>(),
  /** 見出しを order の順に並べ直す（null は No Project Group。ちょうど 1 つ要る） */
  "PUT /api/project-groups/order": route<{ order: (number | null)[] }, ProjectGroupLayout>(),
} as const satisfies Contract;
