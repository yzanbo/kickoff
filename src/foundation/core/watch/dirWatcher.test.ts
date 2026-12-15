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
    await until(() => events.length > 0);
    assert.equal(events[0].key, "root");
    assert.ok(events[0].files.includes("memo.md"));
    assert.ok(!events[0].files.includes(".ignored"));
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
