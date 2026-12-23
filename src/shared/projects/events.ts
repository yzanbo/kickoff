// プロジェクトの SSE の種類
import { event, type EventsOf, type EventTable } from "@shared/foundation/contract";
import type { ProjectGroupLayout } from "./groups";
import type { Project } from "./types";

export const projectEvents = {
  project: event<{ project: Project }>({ access: "device" }),
  project_deleted: event<{ id: number }>({ access: "device" }),
  // グループの一覧か No Project Group の位置が変わった（いつも全部を届ける）
  project_groups: event<{ layout: ProjectGroupLayout }>({ access: "device" }),
} as const satisfies EventTable;

declare module "@shared/foundation/contract" {
  interface ServerEventMap extends EventsOf<typeof projectEvents> {}
}
