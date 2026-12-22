// 置き場をまたぐ移動（createNoteAreaMove）: ファイルを動かしたあとにノートのチャットを外せなければ、ファイルを元の置き場へ戻す
import assert from "node:assert/strict";
import { test } from "vitest";
import type { NoteArea } from "@shared/notes/areas";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { createNoteAreaMove } from "./noteAreaMove";

type MoveCall = [from: string, fromArea: NoteArea, to: string, toArea: NoteArea];

test("入れる: ノートのチャットを外せなければ、動かしたファイルを元の置き場へ戻し、外の画像の許可は覚えたまま失敗を返す", async () => {
  const store = testStore();
  const project = store.projects.create({ name: "案", repo_path: tempDir(), provider: "claude" });
  const moves: MoveCall[] = [];
  const forgotten: string[] = [];
  const move = createNoteAreaMove({
    notes: { moveBetweenAreas: async (_project, from, fromArea, to, toArea) => void moves.push([from, fromArea, to, toArea]) },
    store,
    occupiedBy: () => null,
    noteChats: {
      unlink: () => {
        throw new Error("外せない");
      },
    },
    forgetImages: (_projectId, path) => void forgotten.push(path),
  });
  await assert.rejects(move(project, { from: "設計/案.md", fromArea: "notes", to: "控え/案.md", toArea: "ai_hidden", noteChats: "keep" }), /外せない/);
  assert.deepEqual(moves, [
    ["設計/案.md", "notes", "控え/案.md", "ai_hidden"],
    ["控え/案.md", "ai_hidden", "設計/案.md", "notes"],
  ]);
  assert.deepEqual(forgotten, []);
});
