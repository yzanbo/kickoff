// 全 Docker の受け口（取り決め @shared/docker/contract.ts の allDockerContract。端末には開かない）: Mac 全体の様子と、Kickoff の外のコンテナの一覧・操作・ログ
import { z } from "zod";
import { allDockerContract } from "@shared/docker/contract";
import { DOCKER_OUTSIDE_ACTIONS, type DockerOutsideActionBody } from "@shared/docker/types";
import { implement } from "@/foundation/core/http/implement";
import { flag } from "@/foundation/core/http/zodParts";
import { containerId, dockerLogStream, logUntil, type DockerRouteDeps } from "./docker";

const actionBody = z.object({
  action: z.enum([...DOCKER_OUTSIDE_ACTIONS, "dismiss"]),
  container: containerId,
}) satisfies z.ZodType<DockerOutsideActionBody>;

export function allDockerRoutes({ parts: { lister, outside, watch }, bus, clock }: Omit<DockerRouteDeps, "projectParam">) {
  return implement(allDockerContract, {
    context: {},
    // 様子（?refresh=1 は覚えた compose の設定と、プロジェクトの一覧のもとも捨てて取り直す ［↻］）
    "GET /api/docker": {
      query: z.object({ refresh: flag.optional() }),
      run: ({ query }) => {
        if (query.refresh === "1") {
          lister.refresh();
          outside.invalidate();
        }
        return outside.overview();
      },
    },
    // 見ています（画面が 20 秒ごとに送る。docker events を立て、今の様子を返す）
    "POST /api/docker/watch": { run: () => watch.watchAll() },
    // 操作（待たずに始める。様子は SSE の docker_changed の project_id: null。dismiss は 204）
    "POST /api/docker/actions": {
      body: actionBody,
      run: async ({ body }) => {
        await outside.act(body);
        return body.action === "dismiss" ? undefined : outside.overview();
      },
    },
    "GET /api/docker/logs": {
      query: z.object({ container: containerId }),
      run: ({ query }) => dockerLogStream({ bus, clock }, null, (send) => watch.outsideLogSession(query.container, send)),
    },
    "GET /api/docker/logs/before": {
      query: z.object({ container: containerId, until: logUntil }),
      run: async ({ query }) => ({ lines: await outside.logsBefore(query.container, query.until) }),
    },
    // エンジンが止まっているときの「OrbStack を開く」など（プロジェクトの画面と同じ）
    "POST /api/docker/open-engine": { run: () => lister.openEngine() },
  });
}
