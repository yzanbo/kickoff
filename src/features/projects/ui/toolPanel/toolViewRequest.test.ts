import assert from "node:assert/strict";
import { test } from "vitest";
import { changesRequest } from "./toolViewRequest";

test("changesRequest: ファイル指定なし＋本体でも worktree なし workplace を返しワークツリーから本体へ切り替えられる", () => {
  assert.deepEqual(changesRequest(null, null), { kind: "workplace" });
  assert.deepEqual(changesRequest(undefined, undefined), { kind: "workplace" });
  assert.deepEqual(changesRequest(null, "/repo/wt-a"), { kind: "workplace", worktree: "/repo/wt-a" });
  assert.deepEqual(changesRequest("src/a.ts", null), { kind: "change", path: "src/a.ts" });
  assert.deepEqual(changesRequest("src/a.ts", "/repo/wt-a"), { kind: "change", path: "src/a.ts", worktree: "/repo/wt-a" });
});
