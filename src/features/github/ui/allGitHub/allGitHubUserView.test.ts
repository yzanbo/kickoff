import assert from "node:assert/strict";
import { test } from "vitest";
import { writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "@/features/github/ui/storage";
import { describeAllGitHub } from "./allGitHubUserView";

installMemoryStorage();

test("全 GitHub の説明（get_user_view）: 見ている種類の一覧・開いている issue / PR はプロジェクト付き・CI は実行とジョブ", () => {
  writeSetting(storage.settings.allKind, "pr");
  assert.deepEqual(describeAllGitHub(), { kind: "page", label: "PR の一覧" });
  writeSetting(storage.settings.allSelected("pr"), "3:41");
  assert.deepEqual(describeAllGitHub(), { kind: "github", item: { kind: "pr", number: 41 }, project_id: 3 });
  // 種類ごとに覚えるので、切り替えたらその種類で開いていたもの
  writeSetting(storage.settings.allKind, "ci");
  writeSetting(storage.settings.allSelected("ci"), "3:900:12");
  assert.deepEqual(describeAllGitHub(), { kind: "page", label: "CI の実行 900 のジョブ 12", project_id: 3 });
});
