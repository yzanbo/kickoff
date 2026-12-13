import type { GitHubKind } from "@shared/chat/types";
import { githubPaletteContract } from "@shared/github/contract";
import { client } from "@/foundation/ui/api/client";

/** ⌘K の PR・Issue・CI の実行の呼び手（コアの routes/palette.ts。取り決めは @shared/github/contract.ts） */
const palette = client(githubPaletteContract);
const at = (projectId: number) => ({ params: { projectId } });

export const githubPaletteApi = {
  /** 最後に読んだ issue・PR（GitHub に聞かない。repo が null なら連携先がない） */
  seen: (projectId: number) => palette("GET /api/projects/:projectId/github/seen", at(projectId)),
  /** issue か PR を打った言葉で探す 1 頁（cursor は続き） */
  find: (projectId: number, kind: GitHubKind, q: string, cursor: string | null = null) =>
    palette("GET /api/projects/:projectId/github/find", { ...at(projectId), query: cursor === null ? { kind, q } : { kind, q, cursor } }),
  /** 番号で引く（並びは refs の順。もうないもの・種類が違うものは返さない） */
  lookup: (projectId: number, refs: readonly { kind: GitHubKind; number: number }[]) =>
    palette("GET /api/projects/:projectId/github/lookup", { ...at(projectId), query: { refs: refs.map((r) => `${r.kind}:${r.number}`).join(",") } }),
  /** 最後に読んだ CI の実行（GitHub に聞かない。repo が null なら連携先がない） */
  ciSeen: (projectId: number) => palette("GET /api/projects/:projectId/ci/seen", at(projectId)),
  /** CI の実行を新しいほうから 1 頁（page は 1 から） */
  ciPage: (projectId: number, page: number) => palette("GET /api/projects/:projectId/ci/pages", { ...at(projectId), query: { page } }),
  /** CI の実行を ID で引く（もうない実行は返さない） */
  ciLookup: (projectId: number, ids: readonly number[]) => palette("GET /api/projects/:projectId/ci/lookup", { ...at(projectId), query: { ids: ids.join(",") } }),
};
