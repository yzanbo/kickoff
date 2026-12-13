// Docker の一覧の中のサービス（純粋）。⌘K の「コンテナ」の節と AI の探すツール・開くツールが、同じ並び・同じ決まり（エンジンが動いているときだけ）で読む
import type { DockerCompose, DockerList, DockerServiceInfo } from "./types";

/** 一覧の中のサービス 1 つ（入っている compose と組にする。同じ名前のサービスは compose で見分ける） */
export interface DockerListedService {
  compose: DockerCompose;
  service: DockerServiceInfo;
}

/** 一覧のサービス（compose の並び → サービスの並び。一覧がない・エンジンが動いていなければ空） */
export function dockerServicesIn(list: DockerList | null | undefined): DockerListedService[] {
  if (!list || list.engine !== "ok") return [];
  return list.composes.flatMap((compose) => compose.services.map((service) => ({ compose, service })));
}
