import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { collectUnits } from "./units";
import { createMovePaths } from "./paths";
import { changeDir, createWorld, simpleWorld, write } from "./testing";

test("引っ越したプロジェクトの印と、前のパスといまのパスを返す。動かしたものがないプロジェクトは入れない", async () => {
  const w = createWorld(({ notesDir, notes }, store) => {
    write(path.join(notes, "タスク/0001_a/設計.md"), "録音/1/1.md と タスク/0001_a/設計.md");
    write(path.join(notesDir, "q/メモ.md"));
    store.projects.update(store.projects.create({ name: "q", repo_path: path.join(notesDir, "..", "repo-q"), provider: "claude" }).id, { note_folder: "q" });
  });
  const { record } = await w.run();
  const [marks, paths, none] = await w.withStores(async (store) => {
    const units = async () => (await collectUnits({ db: store.db, settings: store.settings.get(), defaultDir: w.notesDir, dataDir: w.dataDir })).units;
    const deps = { db: store.db, units, chatIdsOf: (id: number) => [id * 10] };
    const moved = createMovePaths({ ...deps, record });
    return [await moved.marks(), await moved.paths(), await createMovePaths({ ...deps, record: null }).marks()] as const;
  });
  assert.deepEqual([Object.keys(marks), none], [["1"], {}]);
  assert.match(marks[1], /^\S+Z \S+Z$/);
  assert.deepEqual(
    paths.projects.map((p) => [p.id, p.mark, p.chat_ids]),
    [[1, marks[1], [10]]],
  );
  const [area] = paths.projects[0].areas;
  assert.deepEqual([area.area, area.roots[0]], ["notes", w.notes]);
  assert.deepEqual([...area.pairs].sort(), [["タスク", "_tasks"], ["タスク/0001_a", "_tasks/0001_a"], ["タスク/0001_a/_design", "_tasks/0001_a/_design"], ["タスク/0001_a/設計.md", "_tasks/0001_a/_design/design.md"]].sort());
  assert.equal(paths.note_hashes.length, 1);
});

test("済んだプロジェクトが、ほかのプロジェクトの引っ越したフォルダに変えたら、そこで済むまで印を返さない", async () => {
  const w = simpleWorld();
  const other = path.join(w.notesDir, "q");
  write(path.join(other, "タスク/0001_a/設計.md"));
  w.withStores((store) => store.projects.update(store.projects.create({ name: "q", repo_path: path.join(w.notesDir, "..", "repo-q"), provider: "claude" }).id, { note_folder: "q" }));
  const marks = async () => {
    const { record } = await w.run();
    changeDir(w, other);
    return w.withStores(async (store) => {
      const units = async () => (await collectUnits({ db: store.db, settings: store.settings.get(), defaultDir: w.notesDir, dataDir: w.dataDir })).units;
      return Object.keys(await createMovePaths({ db: store.db, record, units, chatIdsOf: () => [] }).marks());
    });
  };
  assert.deepEqual(await marks(), []);
  assert.deepEqual(await marks(), ["1", "2"]);
});
