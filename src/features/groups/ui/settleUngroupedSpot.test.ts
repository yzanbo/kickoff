import { onTestFinished, test, vi } from "vitest";
import assert from "node:assert/strict";
import { makeGroup } from "@shared/groups/testing";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { settleUngroupedSpot } from "./settleUngroupedSpot";
import { storage } from "./storage";
import { groupsStore } from "./stores/groups";

installMemoryStorage();

const setting = storage.settings.ungroupedAt(1);

test("settleUngroupedSpot: 前の形（前にあるグループの数）を、いまの並びのグループの ID に直す", () => {
  for (const [count, spot] of [[0, []], [1, [5]], [2, "last"], [9, "last"]] as const) {
    writeSetting(setting, count);
    settleUngroupedSpot(1, [5, 4]);
    assert.deepEqual(readSetting(setting), spot, `前に ${count} 個`);
  }
});

test("settleUngroupedSpot: 覚えていない・もう新しい形なら、そのまま", () => {
  for (const spot of [null, [], [4], "last"] as const) {
    writeSetting(setting, spot);
    settleUngroupedSpot(1, [5, 4]);
    assert.deepEqual(readSetting(setting), spot);
  }
});

test("groupsStore: 一覧が画面に出る前に、数で覚えた位置を直しておく", async () => {
  onTestFinished(() => groupsStore.drop(1));
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json([makeGroup(5), makeGroup(4)])));
  writeSetting(setting, 1);
  let atShown: unknown;
  const stop = groupsStore.subscribe(1, () => {
    if (groupsStore.get(1).loaded) atShown = readSetting(setting);
  });
  onTestFinished(stop);
  await groupsStore.reload(1);
  assert.deepEqual(atShown, [5]);
});
