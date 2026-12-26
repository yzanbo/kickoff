import type { DockerActionBody, DockerList } from "@shared/docker/types";
import { DOCKER_SHARED_PROJECT } from "@shared/docker/types";
import { ApiError } from "@/foundation/ui/api/http";
import { errorText } from "@/foundation/ui/query";
import { confirm, reportFailure } from "@/foundation/ui/kit/ask";
import { dockerApi } from "./api/docker";
import { useWatchedDocker } from "./useWatchedDocker";

/**
 * Docker の画面の状態と操作: 取り直しと「見ています」は useWatchedDocker（そのプロジェクトの docker_changed で取り直す）。
 * refreshNonce が変わったときも取り直す。操作は待たずに始まり、別の作業場所と同じ組になる起動は確かめてから送り直す
 */
export function useDocker(projectId: number, refreshNonce = 0) {
  const { query, reload, openEngine } = useWatchedDocker<DockerList>(
    ["docker", projectId],
    { list: (refresh) => dockerApi.dockerList(projectId, refresh), watch: () => dockerApi.dockerWatch(projectId), openEngine: () => dockerApi.dockerOpenEngine(projectId) },
    (e) => e.project_id === projectId,
    [refreshNonce],
  );
  const { setData } = query;

  /** 操作を送る（別の作業場所と同じ組になる起動は、確かめてから confirm_shared で送り直す） */
  const act = async (body: DockerActionBody) => {
    // 始めたあとの一覧が届けばそのまま出し、届かなければ（cancel・dismiss・失敗）取り直す
    const show = (next: DockerList | undefined | void) => (next ? setData(next) : void reload());
    try {
      show(await dockerApi.dockerAction(projectId, body));
    } catch (e) {
      if (e instanceof ApiError && e.code === DOCKER_SHARED_PROJECT) {
        const ok = await confirm({
          title: "同じ組の名前です",
          message: e.message,
          confirmLabel: "起動する",
        });
        if (ok) show(await dockerApi.dockerAction(projectId, { ...body, confirm_shared: true }).catch(reportFailure("起動できませんでした")));
        return;
      }
      reportFailure("Docker の操作ができませんでした")(e);
      void reload();
    }
  };

  return {
    list: query.data ?? null,
    error: query.error ? errorText(query.error) : null,
    reload,
    act,
    openEngine,
  };
}
