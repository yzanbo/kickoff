// ⌘K の「コンテナ」の節の計算（純粋）: 最近開いたもので Docker のサービスを指す形と読み戻し・「Docker」で光らせる頼み・一覧の中の行にするサービス・画面の行の目印
import type { DockerCompose, DockerList, DockerServiceInfo } from "@shared/docker/types";
import type { RecentRef } from "@/features/palette/ui";
import type { ToolViewOpenRequest } from "@/features/projects/ui";

/** ⌘K で指す Docker のサービス（compose の見出しのキーとサービスの名前。キーは作業場所・組の名前・ファイルから決まり、取り直しても変わらない） */
export interface DockerServiceTarget {
  compose: string;
  service: string;
}

/** 一覧の中のサービス 1 つ（行に出すもの） */
export interface DockerServiceHit {
  target: DockerServiceTarget;
  compose: DockerCompose;
  service: DockerServiceInfo;
}

/** 画面のサービスの行の目印（data-docker-service の値。compose のキーは改行を含むので JSON で包む。最近開いたものの id にも使う） */
export const dockerServiceMark = (target: DockerServiceTarget): string => JSON.stringify([target.compose, target.service]);

/**
 * 最近開いたもので Docker のサービスを指す形（id は画面の行の目印と同じ値。
 * 作業場所は compose のワークツリーで、本体なら null = 行に作業場所のチップを出さない）
 */
export const containerRecentRef = (projectId: number, target: DockerServiceTarget, worktree: string | null): RecentRef => ({
  kind: "container",
  id: dockerServiceMark(target),
  projectId,
  worktree,
});

/** 最近開いたもので指したサービス（読めなければ null） */
export function containerTargetOf(ref: Pick<RecentRef, "id">): DockerServiceTarget | null {
  try {
    const value: unknown = JSON.parse(ref.id);
    return Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && typeof value[1] === "string" ? { compose: value[0], service: value[1] } : null;
  } catch {
    return null;
  }
}

/** 「Docker」の画面でそのサービスの行までスクロールして光らせる頼み（⌘K の行と AI の open_tool_view で同じ） */
export const dockerServiceRequest = (target: DockerServiceTarget): ToolViewOpenRequest => ({ kind: "dockerService", compose: target.compose, service: target.service });

/** 一覧のサービス（compose の並び → サービスの並び。エンジンが動いていなければ空） */
export function dockerServicesOf(list: DockerList | null | undefined): DockerServiceHit[] {
  if (!list || list.engine !== "ok") return [];
  return list.composes.flatMap((compose) => compose.services.map((service) => ({ target: { compose: compose.key, service: service.name }, compose, service })));
}

/** 一覧の中のそのサービス（もうない・エンジンが止まっているなら null） */
export const findDockerService = (list: DockerList | null | undefined, target: DockerServiceTarget): DockerServiceHit | null =>
  dockerServicesOf(list).find((hit) => hit.target.compose === target.compose && hit.target.service === target.service) ?? null;
