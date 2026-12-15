// AI の get_user_view に返す「AI の設定」タブの説明（パス・範囲・行・選択範囲の位置だけで、中身は渡さない）
import type { ViewDescriber } from "@/foundation/ui/shell/viewDescribers";
import { getActiveAiConfigView } from "./aiConfigModel";

export const aiConfigDescriber: ViewDescriber = {
  view: "ai-config",
  describe: ({ projectId, surface }) => {
    const active = getActiveAiConfigView(surface);
    if (!active || !active.path) {
      return { kind: "ai_config", path: null, scope: null, line: null, selection: null, project_id: projectId };
    }
    const cursor = active.readCursor?.() ?? null;
    return {
      kind: "ai_config",
      path: active.path,
      scope: active.scope,
      line: cursor?.line ?? null,
      selection: cursor?.selection ?? null,
      project_id: projectId,
    };
  },
};
