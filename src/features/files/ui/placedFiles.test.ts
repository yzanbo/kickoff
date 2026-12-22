import assert from "node:assert/strict";
import { test } from "vitest";
import { workplaceKey } from "@/foundation/ui/workplace/workplace";
import { fileTabOf, placedFileTabOf } from "./fileTabs";
import { movedPlacedTab, trashedPlacedTab } from "./placedFiles";

const main = placedFileTabOf({ projectId: 1, worktree: null }, { path: "src/a.ts", line: 3 });
const tree = placedFileTabOf({ projectId: 1, worktree: "/wt" }, { path: "src/a.ts" });
const mainRoot = workplaceKey({ projectId: 1, worktree: null });

test("movedPlacedTab: 同じ作業場所のファイルだけを、キーごと新しいパスに替える（見ていた行は残す）", () => {
  const move = movedPlacedTab({ root: mainRoot, from: "src", to: "lib" });
  assert.deepEqual(move(main), placedFileTabOf({ projectId: 1, worktree: null }, { path: "lib/a.ts", line: 3 }));
  assert.equal(move(tree), tree);
});

test("trashedPlacedTab: 同じ作業場所のファイルだけを閉じる。作業場所を持たないタブには触らない", () => {
  const trash = trashedPlacedTab({ root: mainRoot, path: "src" });
  assert.equal(trash(main), null);
  assert.equal(trash(tree), tree);
  const plain = fileTabOf(1, { path: "src/a.ts" });
  assert.equal(trash(plain), plain);
});
