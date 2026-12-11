// プロジェクトの信頼の SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { ChatMcps } from "./contract";
import type { ProjectTrust } from "./types";

export const projectTrustEvents = {
  /** プロジェクトの信頼か、覚えた MCP の答えが変わった（そのプロジェクトの分を丸ごと。スマホの信頼の確かめも変える） */
  project_trust: event<{ trust: ProjectTrust }>({ access: "device" }),
  /** チャットの作業の MCP の様子（止めて始めたもの・AI が知らせた様子）が変わった（丸ごと。信頼の確かめの「止めて始めました」と MCP のピル） */
  chat_mcps: event<{ chat_id: number } & ChatMcps>({ access: "device" }),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof projectTrustEvents> {}
}
