// Docker の画面の「DB で開く」の受け手（open({ kind: "dockerDb" })。行き先の型は docker の useOpenDockerDb.ts が足す）:
// 登録済みの同じ DB ならその接続を選び、なければ取り込みの画面をその案を選んだ形で開く（右サイドバーの DB で）
import { useEffect } from "react";
import type { DockerDbTarget } from "@shared/database/types";
import { request, withQuery } from "@/foundation/ui/api/http";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { showToast } from "@/foundation/ui/kit/toast";
import type { OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { isPopoutWindow, parsePopout } from "@/foundation/ui/navigation/popout";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import type { AppHost } from "@/foundation/ui/shell/points";
import { sidePanelsHandedOut } from "@/features/panel/ui";
import { openSideView } from "@/features/projects/ui";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { requestDbClient, type DbClientRequest } from "@/features/database/ui/state/dbClientRequests";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** 右サイドバーの DB クライアントへの頼み（右サイドバーを描いていないウィンドウから。右サイドバーを描いているウィンドウの dockerDbHost が受ける） */
    dbClientRequest: { surfaceKey: string; request: DbClientRequest };
  }
}

/** 行き先（登録済みの同じ DB の接続・取り込みの案・押せない理由。受け口は database のコアの routes/dockerDb.ts） */
const fetchDockerDbTarget = (projectId: number, compose: string, service: string) =>
  request<DockerDbTarget>("GET", withQuery(`/api/projects/${projectId}/docker/db`, { compose, service }));

/** このウィンドウが右サイドバーを描いているか（右サイドバーの別ウィンドウか、右サイドバーを別ウィンドウへ移していないメインのウィンドウ） */
const drawsRightSidebar = (): boolean => parsePopout(location.hash)?.kind === "side" || (!isPopoutWindow() && !sidePanelsHandedOut());

async function openDockerDb(projectId: number, compose: string, service: string) {
  try {
    const target = await fetchDockerDbTarget(projectId, compose, service);
    if (target.blocked) return showToast(target.blocked);
    const asked: DbClientRequest | null =
      target.connection_id !== null ? { kind: "focus", connectionId: target.connection_id } : target.candidate ? { kind: "import", candidate: target.candidate } : null;
    if (!asked) return;
    // 頼みは右サイドバーの DB クライアントの置き場所へ（右サイドバーを描いているウィンドウが別なら、そのウィンドウへ送る）
    const surfaceKey = dbSurfaceKey({ kind: "side", projectId });
    if (drawsRightSidebar()) requestDbClient(surfaceKey, asked);
    else postWindowMessage("dbClientRequest", { surfaceKey, request: asked });
    openSideView(projectId, "db");
  } catch (e) {
    reportFailure(`${service} を DB で開けませんでした`)(e);
  }
}

export const dockerDbTarget: OpenTargetHandler<"dockerDb"> = {
  kind: "dockerDb",
  open({ projectId, compose, service }) {
    void openDockerDb(projectId, compose, service);
    return true;
  },
};

/** ほかのウィンドウから送られた、右サイドバーの DB クライアントへの頼みを受ける（右サイドバーを描いているウィンドウだけ） */
export const dockerDbHost: AppHost = {
  id: "database.dockerDb",
  windows: "both",
  useEffect: () =>
    useEffect(
      () =>
        onWindowMessage("dbClientRequest", (m) => {
          if (drawsRightSidebar()) requestDbClient(m.surfaceKey, m.request);
        }),
      [],
    ),
};
