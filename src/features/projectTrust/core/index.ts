// プロジェクトの信頼の機能のコアの入口（ほかの機能はここだけを読む）
import { mcpKey } from "@shared/projectTrust/found";
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import { createTrustStore } from "./db/trust";
import { trustChecker, trustGate } from "./gate";
import { trustTurnParts } from "./turnParts";
import { trustRoutes } from "./routes";
import { trustService } from "./service";
import { stoppedMemory } from "./stopped";

/** プロジェクトの信頼: 表と、帯で答えるルートと、実行の門（信頼していない・まだ聞いていないプロジェクトでは AI を始めない） */
export function createProjectTrust(
  k: Kernel,
  deps: { projects: Pick<ProjectsApi, "param" | "store">; chat: Pick<ChatApi, "chatParam" | "provideTrustGate" | "addTurnContributor" | "runner" | "onForget"> },
): CoreFeature {
  const publish = (event: Parameters<typeof k.bus.publish>[0]) => k.bus.publish(event);
  const store = createTrustStore(k.db, publish);
  const stopped = stoppedMemory(publish);
  const projectOf = (id: number) => deps.projects.store.get(id);
  /** 信頼しているプロジェクトで使うと答えた MCP を、止めて始めた作業中のチャットで起動する（途中で起動できない AI は次の作業から） */
  const startUsed = (projectId: number) => {
    const trust = store.get(projectId);
    if (trust.trust !== "trusted") return;
    const used = new Set(trust.mcps.filter((m) => m.answer === "use").map(mcpKey));
    stopped.startUsed(projectId, used, (chatId, mcps) => deps.chat.runner.startMcps(chatId, mcps));
  };
  const service = trustService({
    store,
    projectOf,
    stoppedOf: stopped.of,
    changed: (projectId, chatId) => {
      deps.chat.runner.recheckTrust(projectId, chatId);
      startUsed(projectId);
    },
  });
  const check = trustChecker(service, projectOf);
  deps.chat.provideTrustGate(trustGate(check));
  deps.chat.addTurnContributor(trustTurnParts(check, stopped));
  deps.chat.onForget((chatId) => stopped.forget(chatId));
  return { name: "projectTrust", api: {}, routes: [trustRoutes({ service, projectParam: deps.projects.param, chatParam: deps.chat.chatParam })] };
}
