import assert from "node:assert/strict";
import { test } from "vitest";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { placeSettingsOf, showTask, type TaskPlace } from "./taskPlace";

installMemoryStorage();

test("showTask: 「タスク候補」を見ていても、番号と一緒にタブも「タスク」にする（ほかの置き場所は変えない）", () => {
  const seen = (place: TaskPlace) => {
    const settings = placeSettingsOf(place, 1);
    return [readSetting(settings.open), readSetting(settings.tab)];
  };
  for (const place of ["panel", "window"] as const) writeSetting(placeSettingsOf(place, 1).tab, "candidates");
  showTask("panel", 1, 18);
  assert.deepEqual([seen("panel"), seen("window")], [[18, "tasks"], [0, "candidates"]]);
  showTask("window", 1, 7);
  assert.deepEqual([seen("panel"), seen("window")], [[18, "tasks"], [7, "tasks"]]);
});
