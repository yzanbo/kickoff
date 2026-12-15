// プロジェクトの信頼の機能のコアの入口（ほかの機能はここだけを読む）
import type { TrustState } from "@shared/projectTrust/types";
import { mcpKey } from "@shared/projectTrust/found";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { AiApi } from "@/features/ai/core/index";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import { createTrustStore } from "./db/trust";
import { commandsScope, placeChecker, trustChecker, trustGate } from "./gate";
import { trustTurnParts } from "./turnParts";
import { trustRoutes } from "./routes";
import { trustService } from "./service";
import { chatMcpsMemory } from "./chatMcps";

export { scanWorkplace } from "./scan";
export { parseConfig } from "./parse";

/** プロジェクトの信頼のほかの機能へ出す API */
export interface ProjectTrustApi {
  /** プロジェクトの信頼状態（未確認は null） */
  trustStateOf(projectId: number): TrustState | null;
}

/** プロジェクトの信頼: 表と、信頼の確かめで答えるルートと、実行の門（信頼していない・まだ聞いていないプロジェクトでは AI を始めず、/ のコマンドも作業場所の設定を読まずに聞く） */
export function createProjectTrust(
  k: Kernel,
  deps: { projects: Pick<ProjectsApi, "param" | "store">; ai: Pick<AiApi, "provideCommandsScope">; chat: Pick<ChatApi, "chatParam" | "provideTrustGate" | "addTurnContributor" | "runner" | "onForget"> },
): CoreFeature<ProjectTrustApi> {
  const publish = (event: Parameters<typeof k.bus.publish>[0]) => k.bus.publish(event);
  const store = createTrustStore(k.db, publish);
  const mcps = chatMcpsMemory(publish);
  const projectOf = (id: number) => deps.projects.store.get(id);
  /** 信頼しているプロジェクトで使うと答えた MCP を、止めて始めた作業中のチャットで起動する（途中で起動できない AI は次の作業から） */
  const startUsed = (projectId: number) => {
    const trust = store.get(projectId);
    if (trust.trust !== "trusted") return;
    const used = new Set(trust.mcps.filter((m) => m.answer === "use").map(mcpKey));
    mcps.startUsed(projectId, used, (chatId, refs) => deps.chat.runner.startMcps(chatId, refs));
  };
  const service = trustService({
    store,
    projectOf,
    mcpsOf: mcps.of,
    changed: (projectId, chatId) => {
      deps.chat.runner.recheckTrust(projectId, chatId);
      startUsed(projectId);
    },
  });
  const checkPlace = placeChecker(service);
  const check = trustChecker(checkPlace, projectOf);
  deps.chat.provideTrustGate(trustGate(check));
  deps.ai.provideCommandsScope(commandsScope(checkPlace));
  deps.chat.addTurnContributor(trustTurnParts(check, mcps));
  deps.chat.onForget((chatId) => mcps.forget(chatId));
  // MCP のつなぎ直しは作業中のチャットの AI に頼むだけ（結果は AI が知らせる様子で届く）
  const reconnect = (chatId: number, name: string) => deps.chat.runner.reconnectMcp(chatId, name);
  return {
    name: "projectTrust",
    api: { trustStateOf: (projectId) => store.get(projectId).trust },
    routes: [trustRoutes({ service, reconnect, projectParam: deps.projects.param, chatParam: deps.chat.chatParam })],
  };
}
