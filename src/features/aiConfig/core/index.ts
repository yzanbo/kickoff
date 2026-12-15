// AI の設定の機能のコアの入口（ほかの機能はここだけを読む）
import os from "node:os";
import type { AiApi } from "@/features/ai/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import type { ProjectTrustApi } from "@/features/projectTrust/core/index";
import type { TrashApi } from "@/features/trash/core/index";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import { aiConfigRoutes } from "./routes";
import { AiConfigService } from "./service";
import { readInstalledProviders } from "./serviceOps";
import { openAiConfigToolGroup } from "./tools";
import { AiConfigWatcher } from "./watcher";

export interface AiConfigDeps {
  projects: Pick<ProjectsApi, "param">;
  ai: Pick<AiApi, "providers">;
  chat: Pick<ChatApi, "store" | "runner">;
  trash: Pick<TrashApi, "putPath">;
  projectTrust: Pick<ProjectTrustApi, "trustStateOf">;
}

export interface AiConfigEnv {
  /** ホームフォルダの差し替え（テスト用。省けば os.homedir()） */
  homeDir?: string;
}

export interface AiConfigApi {
  /** 「ファイル」のタブからの保存前に呼び、AI の設定ファイルなら写しを残す */
  beforeProjectFileWrite(workdir: string, relPath: string): Promise<void>;
}

/** AI の設定（一覧・読み書き・写し・見張り・AI が開くツール open_ai_config） */
export function createAiConfig(k: Kernel, deps: AiConfigDeps, env: AiConfigEnv = {}): CoreFeature<AiConfigApi> {
  const homeDir = env.homeDir ?? os.homedir();
  const publish = (e: Parameters<typeof k.bus.publish>[0]) => k.bus.publish(e);
  const watcher = new AiConfigWatcher(homeDir, publish, k.clock);
  const service = new AiConfigService({
    homeDir,
    dataDir: k.paths.dataDir,
    clock: k.clock,
    watcher,
    trash: deps.trash,
    installedProviders: () => readInstalledProviders(deps.ai.providers),
    trustStateOf: deps.projectTrust.trustStateOf,
    busyChatsOf: (projectId) =>
      deps.chat.runner
        .busyChats()
        .filter((c) => deps.chat.store.chats.get(c.id)?.project_id === projectId).length,
  });
  return {
    name: "aiConfig",
    api: { beforeProjectFileWrite: (workdir, relPath) => service.beforeProjectFileWrite(workdir, relPath) },
    routes: [aiConfigRoutes({ projectParam: deps.projects.param, service })],
    aiTools: [openAiConfigToolGroup({ store: deps.chat.store, service, publish })],
    start: () => service.cleanup(),
    stop: () => watcher.close(),
  };
}
