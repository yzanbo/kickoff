// ノートのフォルダの一覧を読む（本物のフォルダで）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { readNoteEntries } from "./noteEntries";

test("readNoteEntries: 読んでいる間に名前が変わった・消えたものは飛ばし、ほかは返す", async () => {
  const dir = tempDir();
  // 1 つずつ見ていくので、数を多くして、終わりのほうのものが見られる前に変える
  const names = Array.from({ length: 400 }, (_, i) => `${String(i).padStart(3, "0")}.md`);
  for (const name of names) fs.writeFileSync(path.join(dir, name), "");
  fs.mkdirSync(path.join(dir, "見た目"));
  fs.writeFileSync(path.join(dir, "見た目", "案.md"), "");
  const reading = readNoteEntries(dir);
  await fs.promises.readdir(dir, { withFileTypes: true });
  await fs.promises.stat(dir);
  fs.renameSync(path.join(dir, "見た目"), path.join(dir, "外見"));
  fs.unlinkSync(path.join(dir, "399.md"));
  const { entries, truncated } = await reading;
  assert.deepEqual(entries.map((e) => e.path), names.slice(0, -1));
  assert.equal(truncated, false);
});
