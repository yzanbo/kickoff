// ⌘K（と AI の開くツール）から「Docker」の画面に頼むサービスの行（頼みの種類はここで足す）
import type { RefObject } from "react";
import type { DockerList } from "@shared/docker/types";
import { useRevealRequest } from "@/foundation/ui/kit/reveal";
import { dockerServiceMark, findDockerService, type DockerServiceTarget } from "./dockerPaletteModel";

declare module "@/features/projects/ui/toolPanel/toolViewRequest" {
  interface ToolViewOpenRequestMap {
    /** 「Docker」の画面でそのサービスの行までスクロールして光らせる（ログ・操作は開かない。選ぶのは利用者） */
    dockerService: DockerServiceTarget;
  }
}

/** 頼まれたサービスの行を、一覧を読み終えてから光らせる（もうないサービス・エンジンが止まっているときは画面を開くだけ） */
export function useRevealDockerService(request: DockerServiceTarget | undefined, list: DockerList | null, root: RefObject<HTMLElement | null>, taken?: () => void): void {
  useRevealRequest(request, {
    find: (wanted) => (list === null ? undefined : findDockerService(list, wanted) ? `[data-docker-service="${CSS.escape(dockerServiceMark(wanted))}"]` : null),
    root,
    data: list,
    taken,
  });
}
