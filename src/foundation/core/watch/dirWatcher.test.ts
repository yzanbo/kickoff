import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { DirWatcher, changedPath } from "./dirWatcher";

test("changedPath: 1 つのファイルだけならそのパス、いくつも・分からなければ null", () => {
  assert.equal(changedPath(["設計/DB.md"]), "設計/DB.md");
  assert.equal(changedPath(new Set(["a.md", "b.md"])), null);
  assert.equal(changedPath([null]), null);
  assert.equal(changedPath([]), null);
});

test("DirWatcher: 外からの変更をまとめて知らせ、ignore で除いたファイルは知らせない", async () => {
  const dir = tempDir({ real: true });
  const events: { key: string; files: (string | null)[] }[] = [];
  const watcher = new DirWatcher<string>({
    settleMs: 40,
    ignore: (file) => file.startsWith("."),
    onChange: (key, files) => events.push({ key, files: [...files] }),
  });
  try {
    watcher.watch("root", dir);
    assert.deepEqual(watcher.keys(), ["root"]);
    await fs.writeFile(path.join(dir, ".ignored"), "x");
    await fs.writeFile(path.join(dir, "memo.md"), "hello");
    // macOS は作ったばかりのフォルダ自身の変更も知らせ、Mac が重いと memo.md より先の 1 回に分かれて届くので、はじめの知らせとは決めない
    await until(() => events.some((e) => e.files.includes("memo.md")));
    assert.ok(events.every((e) => e.key === "root"));
    assert.ok(events.every((e) => !e.files.includes(".ignored")));
  } finally {
    watcher.close();
  }
  assert.deepEqual(watcher.keys(), []);
});

test("DirWatcher: 存在しないフォルダはエラーにせず見張らない", () => {
  const watcher = new DirWatcher<string>({ onChange: () => {} });
  watcher.watch("missing", "/nonexistent-kickoff-watch-dir-0087");
  assert.deepEqual(watcher.keys(), []);
  watcher.close();
});
