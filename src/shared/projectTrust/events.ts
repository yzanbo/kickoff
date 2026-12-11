// プロジェクトの信頼の SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { McpRef } from "./contract";
import type { ProjectTrust } from "./types";

export const projectTrustEvents = {
  /** プロジェクトの信頼か、覚えた MCP の答えが変わった（そのプロジェクトの分を丸ごと。スマホの帯も変える） */
  project_trust: event<{ trust: ProjectTrust }>({ access: "device" }),
  /** チャットの作業が止めて始めた MCP が変わった（ChatTrust.stopped を丸ごと。「止めて始めました」の帯） */
  chat_mcps_stopped: event<{ chat_id: number; mcps: McpRef[] }>({ access: "device" }),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof projectTrustEvents> {}
}
