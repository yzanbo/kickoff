import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { makeProject } from "@shared/projects/testing";
import { folderFiles } from "@/foundation/core/files/folderFiles";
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
