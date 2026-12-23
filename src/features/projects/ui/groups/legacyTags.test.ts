import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { UNTAGGED } from "@shared/projects/tags";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/projects/ui/storage";
import { handOver, legacyGroupFilter, legacyGroupOrder } from "./legacyTags";

const { local } = installMemoryStorage();

const group = (id: number, name: string) => ({ id, name, position: id, created_at: "" });
const groups = [group(1, "仕事"), group(2, "あそび"), group(3, "個人"), group(4, "かぞく")];

test("タグの並び順の引き継ぎ: 覚えた順に並べ、覚えていないものは後ろに日本語の名前順。もうない名前は無視する", () => {
  assert.deepEqual(legacyGroupOrder(groups, ["個人", "消したタグ", "仕事"]), [3, 1, 2, 4]);
  const names = legacyGroupOrder(groups, []).map((id) => groups.find((g) => g.id === id)!.name);
  assert.deepEqual(names, groups.map((g) => g.name).sort((a, b) => a.localeCompare(b, "ja")));
});

test("タグの絞り込みの引き継ぎ: 同じ名前のグループにし、「タグなし」は No Project Group。グループにならなかったタグは外す", () => {
  assert.deepEqual(legacyGroupFilter(groups, ["仕事", UNTAGGED, "付いていないタグ"]), [1, null]);
});

test("タグの絞り込みの引き継ぎ: グループの絞り込みを書いてから、タグの絞り込みを空にする（間で落ちても失わない）", () => {
  vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
  writeSetting(storage.settings.tagFilter, ["個人"]);
  const [set, remove] = [vi.spyOn(local, "setItem"), vi.spyOn(local, "removeItem")];
  onTestFinished(() => {
    set.mockRestore();
    remove.mockRestore();
    vi.unstubAllGlobals();
  });
  handOver({ groups, ungrouped_position: null });
  const written = [set, remove].flatMap((spy) => spy.mock.calls.map(([key], i) => ({ key, at: spy.mock.invocationCallOrder[i] }))).sort((x, y) => x.at - y.at);
  assert.deepEqual(written.map((w) => w.key), [storage.settings.groupFilter.key, storage.settings.tagFilter.key]);
  assert.deepEqual(readSetting(storage.settings.groupFilter), [3]);
});
