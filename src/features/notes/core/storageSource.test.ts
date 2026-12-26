// ノートの使用容量の一覧（測り方は storage の measurePlaces）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { Project } from "@shared/projects/types";
import { makeProject } from "@shared/projects/testing";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { noteStorageSource } from "./storageSource";

test("空のフォルダは出さず、外付けのディスクが外れているものは、大きさが 0 でも理由を添えて出す", async () => {
  const [empty, used] = [tempDir({ real: true }), tempDir({ real: true })];
  const gone = "/Volumes/つないでいないテスト用のディスク/notes";
  const dirs: Record<number, string> = { 1: empty, 2: used, 3: gone };
  const list = [1, 2, 3].map((id): Project => makeProject(id, { name: `P${id}`, note_folder: `p${id}` }));
  const source = noteStorageSource({ projects: { list: () => list, trashed: () => [] }, dirs: { dirsOf: (projects) => projects.map((p) => dirs[p.id]) } });
  const { items } = await source.list!({ [empty]: { bytes: 0, freeable: null, disk: null }, [used]: { bytes: 5, freeable: null, disk: null }, [gone]: { bytes: 0, freeable: null, disk: null } });
  assert.deepEqual(items.map((i) => [i.label, i.facts]), [["P2", [used]], ["P3", [gone, "ディスク「つないでいないテスト用のディスク」が見えません"]]]);
});
