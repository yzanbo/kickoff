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
    // macOS の見張りは watch のあとで始まり、Mac が重いと、始まる前に書いたものは知らせが来ないので、気づかれるまで間を空けて書き直す（続けて書くと、まとめる時間が終わらない）。
    // 作ったばかりのフォルダ自身の変更も、先の 1 回に分かれて届くことがあるので、memo.md をはじめの知らせとは決めない
    let looks = 0;
    await until(async () => {
      if (looks++ % 20 === 0) for (const name of [".ignored", "memo.md"]) await fs.writeFile(path.join(dir, name), String(looks));
      return events.some((e) => e.files.includes("memo.md"));
    }, 10_000);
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
