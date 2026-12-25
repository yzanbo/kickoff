import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { Conflict } from "@/foundation/core/errors";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { createNumbered } from "./candidateNumbering";

test("createNumbered: フォルダの中を見て重ならない名前にする（.md は .md どうし・フォルダは中のすべて。濁点を分けた名前とも比べる）", async () => {
  const dir = tempDir();
  for (const name of ["案.md", "案-2.MD", "案.png", "名称未設定フォルダ".normalize("NFD")]) fs.writeFileSync(path.join(dir, name), "");
  const make = (base: string, ext: "" | ".md") => createNumbered(dir, base, ext, (name) => fs.promises.writeFile(path.join(dir, name), "", { flag: "wx" }));
  assert.equal(await make("案", ".md"), "案-3.md");
  assert.equal(await make("別の案", ".md"), "別の案.md");
  assert.equal(await make("名称未設定フォルダ", ""), "名称未設定フォルダ-2");
  assert.equal(await createNumbered(path.join(dir, "まだない"), "案", ".md", async () => undefined), "案.md");
});

test("createNumbered: 読んだあとでほかが同じ名前を作ったら、読み直して次の番号で作る。続けて重なれば 3 回でやめ、ほかの失敗では作り直さない", async () => {
  const dir = tempDir();
  const tried: string[] = [];
  const raced = await createNumbered(dir, "案", ".md", async (name) => {
    tried.push(name);
    if (tried.length > 1) return;
    fs.writeFileSync(path.join(dir, name), "");
    throw new Conflict("もうあります");
  });
  assert.deepEqual([raced, tried], ["案-2.md", ["案.md", "案-2.md"]]);

  let count = 0;
  const fail = (error: Error) =>
    createNumbered(dir, "案", ".md", async () => {
      count += 1;
      throw error;
    });
  await assert.rejects(fail(Object.assign(new Error("重なった"), { code: "EEXIST" })), /重なった/);
  assert.equal(count, 3);
  await assert.rejects(fail(new Error("書けない")), /書けない/);
  assert.equal(count, 4);
});
