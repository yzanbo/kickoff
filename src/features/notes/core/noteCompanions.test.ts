import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { makeProject } from "@shared/projects/testing";
import { folderFiles, type FolderFiles } from "@/foundation/core/files/folderFiles";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { companionTarget, createNoteCompanions } from "./noteCompanions";

test("companionTarget: ノートと同じ名前で始まる組のファイルはノートの新しい名前に、ほかは名前のまま新しいフォルダへ", () => {
  assert.equal(companionTarget("録音/会議.md", "録音/定例.md", "録音/会議.m4a"), "録音/定例.m4a");
  assert.equal(companionTarget("録音/会議.md", "録音/定例.md", "録音/会議-続き2.m4a"), "録音/定例-続き2.m4a");
  assert.equal(companionTarget("録音/会議.md", "定例.md", "録音/会議.m4a"), "定例.m4a");
  assert.equal(companionTarget("録音/会議.md", "ほか/会議.md", "録音/音声.m4a"), "ほか/音声.m4a");
});

test("moveWith: 大文字・小文字だけを変えると、組の音声も自分自身とぶつからずに変わる。別の音声があれば、ノートに触る前に断る", async () => {
  const root = tempDir();
  for (const name of ["Meeting.md", "Meeting.m4a", "ほか.m4a"]) fs.writeFileSync(path.join(root, name), name);
  const files = folderFiles(root, { outsideMessage: "外", maxAssetBytes: 1024 });
  const companions = createNoteCompanions();
  companions.add({ of: (note) => [note.path.replace(/\.md$/, ".m4a")], moved: () => Promise.resolve() });
  const spot = (name: string) => ({ project: makeProject(1), area: "notes" as const, path: name });
  const names = () => fs.readdirSync(root).sort();

  await companions.moveWith(files, files, spot("Meeting.md"), spot("meeting.md"));
  assert.deepEqual(names(), ["meeting.m4a", "meeting.md", "ほか.m4a"]);
  await assert.rejects(companions.moveWith(files, files, spot("meeting.md"), spot("ほか.md")), /組の音声を一緒に動かせません/);
  assert.deepEqual(names(), ["meeting.m4a", "meeting.md", "ほか.m4a"]);
});

test("moveWith: 組の音声の途中で動かせなければ、動かした分を戻してから断り、知らせない（同じ置き場でも、ほかの置き場へでも）", async () => {
  const [root, other] = [tempDir(), tempDir()];
  const all = ["会議-続き2.m4a", "会議.m4a", "会議.md"];
  for (const name of all) fs.writeFileSync(path.join(root, name), name);
  const opts = { outsideMessage: "外", maxAssetBytes: 1024 };
  const plain = folderFiles(root, opts);
  const refuse = (name: string) => {
    if (name.includes("続き")) throw new Error("動かせない");
  };
  const files: FolderFiles = {
    ...plain,
    move: async (from, to) => (refuse(from), plain.move(from, to)),
    moveTo: async (from, dest, to) => (refuse(from), plain.moveTo(from, dest, to)),
  };
  const companions = createNoteCompanions();
  let told = 0;
  companions.add({ of: () => ["会議.m4a", "会議-続き2.m4a"], moved: () => (told++, Promise.resolve()) });
  const spot = (name: string) => ({ project: makeProject(1), area: "notes" as const, path: name });
  for (const dest of [files, folderFiles(other, opts)]) await assert.rejects(companions.moveWith(files, dest, spot("会議.md"), spot("定例.md")), /動かせない/);
  assert.deepEqual([fs.readdirSync(root).sort(), fs.readdirSync(other), told], [all.sort(), [], 0]);
});

test("moveWith: 行き先の親はディスクの名前に直して返す。直すと元と同じパスになるなら、動かさずに断る。同じフォルダの中なら、元の書き方のまま変えられる", async () => {
  const root = tempDir();
  fs.mkdirSync(path.join(root, "UI"));
  fs.writeFileSync(path.join(root, "UI", "案.md"), "案");
  const files = folderFiles(root, { outsideMessage: "外", maxAssetBytes: 1024 });
  const companions = createNoteCompanions();
  const move = (from: string, to: string) => companions.moveWith(files, files, { project: makeProject(1), area: "notes", path: from }, { project: makeProject(1), area: "notes", path: to });
  await assert.rejects(move("UI/案.md", "ui/案.md"), /同じ名前/);
  assert.equal(await move("UI/案.md", "ui/案a.md"), "UI/案a.md");
  assert.equal(await move("ui/案a.md", "ui/案A.md"), "ui/案A.md");
  assert.deepEqual(fs.readdirSync(path.join(root, "UI")), ["案A.md"]);
});
