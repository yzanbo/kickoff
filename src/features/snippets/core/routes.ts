// 定型文の受け口（取り決めは @shared/snippets/contract.ts）
import { snippetContract } from "@shared/snippets/contract";
import type { Project } from "@shared/projects/types";
import type { SnippetScope } from "@shared/snippets/types";
import { isScopeEmpty } from "@shared/snippets/snippets";
import type { SnippetStore } from "./db/snippets";
import { idParam, implement } from "@/foundation/core/http/implement";
import { Invalid } from "@/foundation/core/errors";
import { newSnippetSchema, snippetOrderSchema, snippetPatchSchema } from "./schemas";

interface RouteProjects {
  require(id: number): Project;
  store: { get(id: number): Project | undefined; trashedIds(): Set<number> };
}

export function snippetRoutes(d: { snippets: SnippetStore; projects: RouteProjects }) {
  /**
   * 変える範囲から、もうないプロジェクトを外す。画面はゴミ箱に入れた・消したプロジェクトの ID も知らないまま残して送る
   * （ゴミ箱に入れても知らせは消したときと同じで見分けられず、戻したときに範囲から消えていないように）。
   * ゴミ箱のものは残し（店も残す）、消したものだけを外す。外して空になったら、作るときと同じく断る
   */
  const keepExisting = (scope: SnippetScope): SnippetScope => {
    const trashed = d.projects.store.trashedIds();
    const kept = { ...scope, project_ids: scope.project_ids.filter((id) => trashed.has(id) || d.projects.store.get(id) !== undefined) };
    if (isScopeEmpty(kept)) throw new Invalid("プロジェクトかタグを 1 つ以上選んでください（選んでいたプロジェクトはもうありません）");
    return kept;
  };
  return implement(snippetContract, {
    context: { snippetId: idParam((id) => d.snippets.get(id), "定型文が見つかりません") },
    "GET /api/snippets": { run: () => d.snippets.list() },
    "POST /api/snippets": {
      body: newSnippetSchema,
      run: ({ body }) => {
        for (const id of body.scope.project_ids) d.projects.require(id);
        return d.snippets.create(body);
      },
    },
    "PUT /api/snippets/order": { body: snippetOrderSchema, run: ({ body }) => d.snippets.reorder(body.ids) },
    "PATCH /api/snippets/:snippetId": {
      body: snippetPatchSchema,
      run: ({ snippetId, body }) => d.snippets.update(snippetId.id, { ...body, ...(body.scope ? { scope: keepExisting(body.scope) } : {}) }),
    },
    "DELETE /api/snippets/:snippetId": { run: ({ snippetId }) => void d.snippets.delete(snippetId.id) },
  });
}
