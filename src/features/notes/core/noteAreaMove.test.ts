// 置き場をまたぐ移動（createNoteAreaMove）: ファイルを動かしたあとにノートのチャットを外せなければ、ファイルを元の置き場へ戻す
import assert from "node:assert/strict";
import { test } from "vitest";
import type { HideNoteChats, NoteArea } from "@shared/notes/areas";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testStore } from "@/app/core/testing/testStore";
import { noteFiles } from "./service";
import { createNoteAreaMove, type NoteAreaMoveDeps } from "./noteAreaMove";

type MoveCall = [from: string, fromArea: NoteArea, to: string, toArea: NoteArea];

/** 「設計/案.md」を AI に見せないノートへ入れる（deps で差し替える） */
function hide(deps: Partial<Pick<NoteAreaMoveDeps, "occupiedBy">> & { noteChats?: Partial<NoteAreaMoveDeps["noteChats"]>; onMove?: () => void }) {
  const store = testStore();
  const project = store.projects.create({ name: "案", repo_path: tempDir(), provider: "claude" });
  store.chats.create({ project_id: project.id, provider: "claude", title: "案", status: "completed", note_path: "設計/案.md" });
  const moves: MoveCall[] = [];
  const forgotten: string[] = [];
  const unlinked: string[] = [];
  const move = createNoteAreaMove({
    notes: {
      moveBetweenAreas: async (_project, from, fromArea, to, toArea) => {
        moves.push([from, fromArea, to, toArea]);
        deps.onMove?.();
        return to;
      },
      movableFiles: async () => noteFiles("/"),
      refuseTarget: () => {},
    },
    store,
    occupiedBy: deps.occupiedBy ?? (() => null),
    noteChats: { unlink: (_projectId, path) => void unlinked.push(path), clearReservations: async () => {}, ...deps.noteChats },
    forgetImages: (_projectId, path) => void forgotten.push(path),
  });
  const run = (noteChats?: HideNoteChats) => move(project, { from: "設計/案.md", fromArea: "notes", to: "控え/案.md", toArea: "ai_hidden", noteChats });
  return { run, moves, forgotten, unlinked };
}

/** 動かして、元の置き場へ戻した */
const THERE_AND_BACK: MoveCall[] = [
  ["設計/案.md", "notes", "控え/案.md", "ai_hidden"],
  ["控え/案.md", "ai_hidden", "設計/案.md", "notes"],
];

test("入れる: ノートのチャットを外せなければ、動かしたファイルを元の置き場へ戻し、外の画像の許可は覚えたまま失敗を返す", async () => {
  const { run, moves, forgotten } = hide({
    noteChats: {
      unlink: () => {
        throw new Error("外せない");
      },
    },
  });
  await assert.rejects(run("keep"), /外せない/);
  assert.deepEqual([moves, forgotten], [THERE_AND_BACK, []]);
});

test("入れる: ファイルを動かしている間にノートのチャットが作業を始めたら、外さずにファイルを元の置き場へ戻して断る", async () => {
  let started = false;
  const { run, moves, unlinked } = hide({ occupiedBy: () => (started ? "busy" : null), onMove: () => void (started = true) });
  await assert.rejects(run("keep"), /作業中なので/);
  assert.deepEqual([moves, unlinked], [THERE_AND_BACK, []]);
});

test("入れる: 作業中のもの・扱いを選んでいないものがあれば、ファイルを動かす前に断る", async () => {
  const busy = hide({ occupiedBy: () => "busy" });
  await assert.rejects(busy.run("keep"), /作業中なので/);
  const unchosen = hide({});
  await assert.rejects(unchosen.run(), /チャットの扱いを選んでから/);
  assert.deepEqual([busy.moves, unchosen.moves], [[], []]);
  await unchosen.run("keep");
  assert.deepEqual([unchosen.moves.length, unchosen.unlinked, unchosen.forgotten], [1, ["設計/案.md"], ["設計/案.md"]]);
});
