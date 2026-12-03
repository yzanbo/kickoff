import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { copyTree } from "./copyTree";

test("copyTree: 中身・権限・時刻・シンボリックリンクをそのまま写し、写した量を合計まで知らせる", async () => {
  const dir = tempDir();
  const from = path.join(dir, "from");
  fs.mkdirSync(path.join(from, "sub"), { recursive: true });
  fs.writeFileSync(path.join(from, "a.txt"), "aaa");
  fs.writeFileSync(path.join(from, "sub", "run.sh"), "#!/bin/sh\n");
  fs.chmodSync(path.join(from, "sub", "run.sh"), 0o755);
  fs.symlinkSync("../a.txt", path.join(from, "sub", "link"));
  const old = new Date("2026-01-02T03:04:05Z");
  fs.utimesSync(path.join(from, "a.txt"), old, old);
  fs.utimesSync(path.join(from, "sub"), old, old);
  const seen: [number, number][] = [];
  const to = path.join(dir, "to");
  await copyTree(from, to, (copied, total) => seen.push([copied, total]));
  assert.equal(fs.readFileSync(path.join(to, "a.txt"), "utf8"), "aaa");
  assert.equal(fs.statSync(path.join(to, "sub", "run.sh")).mode & 0o777, 0o755);
  assert.equal(fs.readlinkSync(path.join(to, "sub", "link")), "../a.txt");
  assert.equal(fs.statSync(path.join(to, "a.txt")).mtimeMs, old.getTime());
  assert.equal(fs.statSync(path.join(to, "sub")).mtimeMs, old.getTime(), "フォルダの時刻は中を写したあとで合わせる");
  const total = 3 + "#!/bin/sh\n".length;
  assert.deepEqual(seen[0], [0, total]);
  assert.deepEqual(seen.at(-1), [total, total]);
  assert.ok(fs.existsSync(path.join(from, "a.txt")), "元は残す");
});

test("copyTree: 写す先がもうあれば投げる（上書きしない）", async () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, "from"));
  fs.mkdirSync(path.join(dir, "to"));
  await assert.rejects(copyTree(path.join(dir, "from"), path.join(dir, "to")), /EEXIST/);
});
