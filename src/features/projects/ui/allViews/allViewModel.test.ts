import assert from "node:assert/strict";
import { test } from "vitest";
import { projectFoldKey, projectSection } from "./allViewModel";

test("projectSection: プロジェクトの欄は id ごとのキー（p<id>）で、初めは閉じる", () => {
  assert.equal(projectFoldKey(3), "p3");
  assert.deepEqual(projectSection({ id: 3, name: "アプリ" }), { foldKey: "p3", projectId: 3, title: "アプリ", defaultOpen: false });
});
