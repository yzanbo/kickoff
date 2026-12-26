import { test } from "vitest";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { makeProject } from "@shared/projects/testing";
import type { NoteArea } from "@shared/notes/areas";
import { createFixedFolders } from "./fixedFolders";

/** ふつうのノートだけで守る「_box」と、どちらの置き場でも守る「_both」 */
function setup() {
  const root = tempDir({ real: true });
  const fixed = createFixedFolders({ dirOf: (_project, area) => path.join(root, area) });
  fixed.add({ path: "_box", label: "_箱", areas: ["notes"], reason: "箱" });
  fixed.add({ path: "_both", label: "_両方", areas: ["notes", "ai_hidden"], reason: "両方" });
  for (const area of ["notes", "ai_hidden"]) for (const name of ["_box/中", "_both"]) fs.mkdirSync(path.join(root, area, name), { recursive: true });
  const project = makeProject(1);
  return { root, fixed, refusalOf: (file: string, area: NoteArea = "notes") => fixed.refusalOf(project, area, file) };
}

test("守るフォルダ: 書き方が違っても同じ実体なら断り、中のもの・ほかのフォルダ・まだないフォルダは断らない", async () => {
  const { root, refusalOf } = setup();
  for (const file of ["_box", "_box/", "./_box", "_box/中/.."]) assert.equal(await refusalOf(file), "箱", file);
  // 大文字・小文字を区別しないディスクでは、違う大文字でも同じフォルダに当たる
  if (fs.existsSync(path.join(root, "notes", "_BOX"))) assert.equal(await refusalOf("_BOX"), "箱");
  assert.equal(await refusalOf("_box/中"), null);
  assert.equal(await refusalOf("ない"), null);
  fs.renameSync(path.join(root, "notes", "_box"), path.join(root, "notes", "別"));
  assert.equal(await refusalOf("_box"), null);
  assert.equal(await refusalOf("別"), null);
});

test("守るフォルダ: 登録した置き場だけで守る", async () => {
  const { root, fixed, refusalOf } = setup();
  assert.equal(await refusalOf("_box", "ai_hidden"), null);
  assert.equal(await refusalOf("_both", "ai_hidden"), "両方");
  assert.deepEqual(fixed.listOf("ai_hidden"), [{ path: "_both", reason: "両方" }]);
  assert.deepEqual(fixed.pathsIn(path.join(root, "notes"), "notes"), [path.join(root, "notes", "_box"), path.join(root, "notes", "_both")]);
});

test("守るフォルダ: 画面の名前と本当の名前の組を、登録した順に返す（AI に伝える）", () => {
  assert.deepEqual(setup().fixed.names(), [
    { label: "_箱", path: "_box" },
    { label: "_両方", path: "_both" },
  ]);
});
