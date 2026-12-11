// プロジェクトの信頼の機能のコアの入口（ほかの機能はここだけを読む）
import type { CoreFeature } from "@/foundation/core/feature";
import type { Kernel } from "@/foundation/core/kernel";
import type { ChatApi } from "@/features/chat/core/index";
import type { ProjectsApi } from "@/features/projects/core/index";
import { createTrustStore } from "./db/trust";
import { trustRoutes } from "./routes";
import { trustService } from "./service";

/** プロジェクトの信頼: 表と、帯で答えるルート */
export function createProjectTrust(k: Kernel, deps: { projects: Pick<ProjectsApi, "param" | "store">; chat: Pick<ChatApi, "chatParam"> }): CoreFeature {
  const store = createTrustStore(k.db, (event) => k.bus.publish(event));
  const service = trustService({ store, projectOf: (id) => deps.projects.store.get(id) });
  return { name: "projectTrust", api: {}, routes: [trustRoutes({ service, projectParam: deps.projects.param, chatParam: deps.chat.chatParam })] };
}
