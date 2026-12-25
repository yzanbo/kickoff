// 移る予約の元に選んだブランチの守り: 同じリポジトリかを読めないとき
import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { createMoveBases } from "./moveBases";

test("予約したチャットのリポジトリを読めなければ、消すのは断るが、名前の変更では予約を書き換えない（ほかのリポジトリの同じ名前かもしれない）", async () => {
  const { dir } = gitRepo({ files: { "a.txt": "a\n" } });
  const folders = new Map([[1, dir], [2, "/Volumes/kickoff-test-no-disk/app"]]);
  const renamed: number[] = [];
  const bases = createMoveBases({
    runner: { reservedBases: () => [1, 2].map((chatId) => ({ chatId, ref: "refs/heads/base" })), renameReservedBase: (chatId) => void renamed.push(chatId), plannedFolders: () => [{ chatId: 1, folder: "/wt/a", newBranch: "feat/a" }, { chatId: 1, folder: "/wt/b", newBranch: null }, { chatId: 2, folder: "/wt/c", newBranch: "feat/c" }] },
    store: { chats: { get: (id: number) => makeChat(id, { project_id: id }) }, projects: { get: (id: number) => ({ repo_path: folders.get(id) }) } } as unknown as Parameters<typeof createMoveBases>[0]["store"],
  });
  await bases.renamed(dir, "base", "next");
  assert.deepEqual(renamed, [1]);
  // これから作るブランチの名前は、同じ本体の予約の分だけ
  assert.deepEqual(bases.plannedNames(dir), ["feat/a"]);
  folders.delete(1);
  folders.set(1, "/Volumes/kickoff-test-no-disk/app");
  await assert.rejects(bases.assertFree(dir, ["refs/heads/base"]), /元に移る予約/);
});
