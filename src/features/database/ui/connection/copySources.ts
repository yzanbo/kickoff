// ほかのプロジェクトの接続を写すダイアログの、写す元の一覧（React に依らない）
import { isActiveUserProject, isCommonProject, type ProjectKind } from "@shared/projects/kinds";
import { COMMON_CONNECTIONS_TITLE } from "@/features/database/ui/dbFormat";

/** プロジェクトごとの接続（読めなかったら null） */
export interface CopySourceEntry<P, C> {
  project: P;
  connections: C[] | null;
}

/**
 * 写す元にするプロジェクト（写す先は外す）: いちばん上に共通（組の名前は「共通の接続」。全 DB の欄と同じ並び）、その下にアーカイブしていない
 * 利用者のプロジェクトを渡した順で。共通の欄で開いたら、写す先と同じなので共通の組は出さない
 */
export function copySourceProjects(projects: readonly { id: number; name: string; kind: ProjectKind | null; archived_at: string | null }[], targetId: number): { id: number; name: string }[] {
  const others = projects.filter((p) => p.id !== targetId);
  return [...others.filter(isCommonProject).map((p) => ({ id: p.id, name: COMMON_CONNECTIONS_TITLE })), ...others.filter(isActiveUserProject).map((p) => ({ id: p.id, name: p.name }))];
}

/** 接続のあるプロジェクトの組と、接続の一覧を読めなかったプロジェクトの名前（読めなかったものを「接続がない」と見分けられるように） */
export function copySourcesOf<P extends { name: string }, C>(entries: readonly CopySourceEntry<P, C>[]): { groups: { project: P; connections: C[] }[]; failed: string[] } {
  return {
    groups: entries.flatMap((e) => (e.connections && e.connections.length > 0 ? [{ project: e.project, connections: e.connections }] : [])),
    failed: entries.filter((e) => e.connections === null).map((e) => e.project.name),
  };
}
