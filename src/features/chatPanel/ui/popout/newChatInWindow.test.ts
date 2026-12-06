import assert from "node:assert/strict";
import { test } from "vitest";
import { projectOfShownTab } from "./newChatInWindow";

test("projectOfShownTab: チャットはそのチャットの、送る前の新しいチャットは作成先のプロジェクト（ほかのタブ・分からない下書きは null）", () => {
  const drafts = new Map([["new-1", 7]]);
  const draftProjectOf = (key: string) => drafts.get(key);
  assert.equal(projectOfShownTab({ kind: "chat", key: "chat-3", id: 3, projectId: 5 }, draftProjectOf), 5);
  assert.equal(projectOfShownTab({ kind: "new", key: "new-1" }, draftProjectOf), 7);
  assert.equal(projectOfShownTab({ kind: "new", key: "new-2" }, draftProjectOf), null);
  assert.equal(projectOfShownTab(undefined, draftProjectOf), null);
});
