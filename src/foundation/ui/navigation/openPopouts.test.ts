import assert from "node:assert/strict";
import { test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { isPopoutOpen } from "./openPopouts";
import { popoutKinds, popoutPath, type PopoutKind } from "./popout";

const changes: PopoutKind<"changes"> = { kind: "changes", fields: { chatId: "number", projectId: "number", worktree: "string?", focus: "string?" }, label: "", Page: () => null };

test("開いている別ウィンドウ: 開くときに渡すのと同じ URL のハッシュで、一覧にあるかを見る（別の行き先・空の一覧は false）", () => {
  useTestContributions([popoutKinds.item(changes)]);
  const routes = new Set([popoutPath({ kind: "changes", chatId: 3, projectId: 1 })]);
  assert.equal(isPopoutOpen(routes, { kind: "changes", chatId: 3, projectId: 1 }), true);
  assert.equal(isPopoutOpen(routes, { kind: "changes", chatId: 4, projectId: 1 }), false);
  assert.equal(isPopoutOpen(new Set(), { kind: "changes", chatId: 3, projectId: 1 }), false);
});
