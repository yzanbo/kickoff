import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { describeView, viewDescribers } from "@/foundation/ui/shell/viewDescribers";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { setActiveAiConfigView } from "./aiConfigModel";
import { aiConfigDescriber } from "./viewDescriber";

test("aiConfigDescriber: 開いていないときと開いているときの説明を返す（中身は含まない）", () => {
  useTestContributions([viewDescribers.item(aiConfigDescriber)]);
  onTestFinished(() => setActiveAiConfigView("side-7", null));

  assert.deepEqual(describeView("ai-config", { projectId: 7, surface: "side-7" }), {
    kind: "ai_config",
    path: null,
    scope: null,
    line: null,
    selection: null,
    project_id: 7,
  });

  setActiveAiConfigView("side-7", {
    path: "~/.claude/settings.json",
    scope: "user",
    readCursor: () => ({ line: 12, selection: { from_line: 10, from_column: 1, to_line: 14, to_column: 20 } }),
  });

  assert.deepEqual(describeView("ai-config", { projectId: 7, surface: "side-7" }), {
    kind: "ai_config",
    path: "~/.claude/settings.json",
    scope: "user",
    line: 12,
    selection: { from_line: 10, from_column: 1, to_line: 14, to_column: 20 },
    project_id: 7,
  });
});
