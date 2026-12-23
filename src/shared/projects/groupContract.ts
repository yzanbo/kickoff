// プロジェクトのグループの取り決め（ルートは src/features/projects/core/groups/routes.ts）。プロジェクトの所属は PATCH /api/projects/:projectId の group_id
import { empty, route, type Contract } from "@shared/foundation/contract";
import type { ProjectGroup, ProjectGroupLayout } from "./groups";

export const projectGroupContract = {
  /** グループの一覧と No Project Group の位置 */
  "GET /api/project-groups": route<never, ProjectGroupLayout>({ access: "device" }),
  /** 作る（いちばん後ろ）。project_id を書けば、そのプロジェクトを作ったグループに入れる。同じ名前があれば 409 */
  "POST /api/project-groups": route<{ name: string; project_id?: number }, ProjectGroup>({ status: 201 }),
  /** 名前を変える（同じ名前があれば 409） */
  "PATCH /api/project-groups/:groupId": route<{ name: string }, ProjectGroup>(),
  /**
   * 消す（中のプロジェクトは No Project Group に戻る）。choices は、上の機能が登録した「消すときの選択」のキーごとの値（登録のないキーは 400、
   * 送らなければその機能の決まった扱い）
   */
  "DELETE /api/project-groups/:groupId": empty<{ choices: Record<string, unknown> }>(),
  /** 見出しを order の順に並べ直す（null は No Project Group。ちょうど 1 つ要る） */
  "PUT /api/project-groups/order": route<{ order: (number | null)[] }, ProjectGroupLayout>(),
  /** 画面が覚えていたタグの並び順を当てる（移行のあとに 1 回だけ効く。受け取ったあと・利用者が並べたあとは何もしない） */
  "POST /api/project-groups/legacy-order": empty<{ order: number[] }>(),
} as const satisfies Contract;
