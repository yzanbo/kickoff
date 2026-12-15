import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { test } from "vitest";
import { Invalid } from "@/foundation/core/errors";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { mergeJsonThreeWay, writeAtomicPreserveMode } from "./merge";

test("mergeJsonThreeWay: 利用者が変えたキーだけ最新へ重ね、CLI が更新したキーを消さない", () => {
  const base = JSON.stringify({ numStartups: 10, mcpServers: { a: { command: "old" } } }, null, 2);
  const edited = JSON.stringify({ numStartups: 10, mcpServers: { a: { command: "new" }, b: { command: "added" } } }, null, 2);
  const latest = JSON.stringify({ numStartups: 11, lastSeen: "x", mcpServers: { a: { command: "old" } } }, null, 2);

  const res = mergeJsonThreeWay(base, edited, latest);
  assert.equal(res.ok, true);
  if (res.ok) {
    const parsed = JSON.parse(res.merged);
    assert.equal(parsed.numStartups, 11);
    assert.equal(parsed.lastSeen, "x");
    assert.deepEqual(parsed.mcpServers, { a: { command: "new" }, b: { command: "added" } });
    assert.equal(res.merged.endsWith("\n"), false, "最新の末尾改行なしを保つ");
  }
});

test("mergeJsonThreeWay: 同じキーを両方が違う値に変えたら衝突を返し、壊れた JSON は Invalid", () => {
  const base = '{"a": 1}';
  const edited = '{"a": 2}';
  const latest = '{"a": 3}';
  const res = mergeJsonThreeWay(base, edited, latest);
  assert.equal(res.ok, false);
  if (!res.ok) assert.deepEqual(res.conflictKeys, ["a"]);
  assert.throws(() => mergeJsonThreeWay(base, "{broken", latest), Invalid);
});

test("writeAtomicPreserveMode: 元のファイルの権限（0600）を写して書き換える", async () => {
  const dir = tempDir({ real: true });
  const file = path.join(dir, "config.toml");
  await fs.writeFile(file, "a = 1\n", { mode: 0o600 });
  await fs.chmod(file, 0o600);
  await writeAtomicPreserveMode(file, "a = 2\n");
  const stat = await fs.stat(file);
  assert.equal(stat.mode & 0o777, 0o600);
  assert.equal(await fs.readFile(file, "utf8"), "a = 2\n");
});
