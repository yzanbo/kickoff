// Docker の SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";

export const dockerEvents = {
  /**
   * Docker の画面: そのプロジェクトのコンテナ・操作の様子が変わった（受けた画面は一覧を取り直す）。
   * project_id が null なら、全 Docker の Mac 全体・Kickoff の外のコンテナ（全 Docker の画面はどの値でも取り直す）
   */
  docker_changed: event<{ project_id: number | null }>(),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof dockerEvents> {}
}
