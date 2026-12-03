import assert from "node:assert/strict";
import { test } from "vitest";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { storage } from "@/features/github/ui/storage";
import { describeAllGitHub } from "./allGitHubUserView";
import { openAllGitHubItem } from "./openAllGitHubItem";

installMemoryStorage();

test("openAllGitHubItem: 全 GitHub の右をその issue・PR にし、種類が違えば種類も切り替える（ツールパネルの GitHub の開いているものは変えない）", () => {
  writeSetting(storage.settings.allKind, "issue");
  writeSetting(storage.settings.allSelected("issue"), "3:12");
  writeSetting(storage.settings.selected(3), "issue:7");
  // issue の本文の中の PR へのリンク
  openAllGitHubItem(3, { kind: "pr", number: 41 });
  assert.equal(readSetting(storage.settings.allKind), "pr");
  assert.deepEqual(describeAllGitHub(), { kind: "github", item: { kind: "pr", number: 41 }, project_id: 3 });
  // issue で開いていたものは issue に戻ったときのために残す
  assert.equal(readSetting(storage.settings.allSelected("issue")), "3:12");
  assert.equal(readSetting(storage.settings.selected(3)), "issue:7");
});
