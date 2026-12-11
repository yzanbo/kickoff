// プロジェクトの信頼の機能のコアの入口（ほかの機能はここだけを読む）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import { createTrustStore } from "./db/trust";
import { trustGate } from "./gate";
import { trustTurnParts } from "./turnParts";
import { trustRoutes } from "./routes";
import { trustService } from "./service";

/** プロジェクトの信頼: 表と、帯で答えるルートと、実行の門（信頼していない・まだ聞いていないプロジェクトでは AI を始めない） */
export function createProjectTrust(k: Kernel, deps: { projects: Pick<ProjectsApi, "param" | "store">; chat: Pick<ChatApi, "chatParam" | "provideTrustGate" | "addTurnContributor" | "runner"> }): CoreFeature {
  const store = createTrustStore(k.db, (event) => k.bus.publish(event));
  const projectOf = (id: number) => deps.projects.store.get(id);
  const service = trustService({ store, projectOf, changed: (projectId, chatId) => deps.chat.runner.recheckTrust(projectId, chatId) });
  const gate = trustGate(service, projectOf);
  deps.chat.provideTrustGate(gate);
  deps.chat.addTurnContributor(trustTurnParts(gate));
  return { name: "projectTrust", api: {}, routes: [trustRoutes({ service, projectParam: deps.projects.param, chatParam: deps.chat.chatParam })] };
}
