import assert from "node:assert/strict";
import { test } from "vitest";
import { writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "@/features/worktrees/ui/storage";
import { describeAllChanges } from "./allChangesUserView";

installMemoryStorage();

test("全変更の説明（get_user_view）: 開いていなければ一覧（null）、開いていれば作業場所の変更（本体は worktree が null）", () => {
  assert.equal(describeAllChanges(), null);
  writeSetting(storage.settings.allSelected, "5:/work/app-worktrees/feat");
  assert.deepEqual(describeAllChanges(), { kind: "changes", worktree: "/work/app-worktrees/feat", focus: null, project_id: 5 });
  writeSetting(storage.settings.allSelected, "5:");
  assert.deepEqual(describeAllChanges(), { kind: "changes", worktree: null, focus: null, project_id: 5 });
});
