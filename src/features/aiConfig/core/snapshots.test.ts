import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { AiConfigSnapshotStore, MAX_SAVED_SNAPSHOTS, SNAPSHOT_TTL_MS } from "./snapshots";

test("写しの保持: 初めの中身は 20 件に数えず残し、通常保存は 20 件で古いものから消す", async () => {
  const root = tempDir({ real: true });
  const dataDir = path.join(root, "data");
  const target = path.join(root, "settings.json");
  fs.writeFileSync(target, '{"v":0}');
  const clock = manualClock(Date.parse("2026-01-01T00:00:00Z"));
  const store = new AiConfigSnapshotStore(dataDir, clock);

  await store.recordFile({ realPath: target, logicalPath: "~/.claude/settings.json", scope: "user", content: '{"v":0}' });
  for (let i = 1; i <= 22; i++) {
    await clock.advance(1000);
    await store.recordFile({ realPath: target, logicalPath: "~/.claude/settings.json", scope: "user", content: `{"v":${i}}` });
  }
  const list = store.list(target);
  assert.equal(list.length, MAX_SAVED_SNAPSHOTS + 1);
  assert.equal(list[list.length - 1]!.initial, true);
  const initContent = await store.read(target, list[list.length - 1]!.id);
  assert.equal(initContent.content, '{"v":0}');
  const latestContent = await store.read(target, list[0]!.id);
  assert.equal(latestContent.content, '{"v":22}');
});

test("30 日片付け: ファイルがある間は初めの中身が残り、ファイルが消えたら 30 日後に初めの中身ごと消える", async () => {
  const root = tempDir({ real: true });
  const dataDir = path.join(root, "data");
  const target = path.join(root, "settings.json");
  fs.writeFileSync(target, '{"v":0}');
  const clock = manualClock(Date.parse("2026-01-01T00:00:00Z"));
  const store = new AiConfigSnapshotStore(dataDir, clock);

  await store.recordFile({ realPath: target, logicalPath: "~/.claude/settings.json", scope: "user", content: '{"v":0}' });
  await clock.advance(1000);
  await store.recordFile({ realPath: target, logicalPath: "~/.claude/settings.json", scope: "user", content: '{"v":1}' });

  await clock.advance(SNAPSHOT_TTL_MS + 24 * 3600 * 1000);
  await store.cleanup();
  assert.equal(store.list(target).length, 1);
  assert.equal(store.list(target)[0]!.initial, true);

  fs.unlinkSync(target);
  await store.cleanup();
  assert.equal(store.hasSnapshot(target), false);
});

test("消したリンクの行き先の記憶は 30 日で忘れる", async () => {
  const root = tempDir({ real: true });
  const clock = manualClock(Date.parse("2026-01-01T00:00:00Z"));
  const store = new AiConfigSnapshotStore(root, clock);
  const linkPath = path.join(root, ".claude", "CLAUDE.md");
  await store.rememberDeletedLink(linkPath, "/target/AGENTS.md", "~/.claude/CLAUDE.md", "user");
  assert.equal(store.rememberedLink(linkPath), "/target/AGENTS.md");
  await clock.advance(SNAPSHOT_TTL_MS + 1000);
  assert.equal(store.rememberedLink(linkPath), null);
});

test("list() と hasSnapshot() は cleanup 前でも 30 日超過分を除外し、readDirSnapshot は未知の ID を拒否する", async () => {
  const root = tempDir({ real: true });
  const dataDir = path.join(root, "data");
  const target = path.join(root, "settings.json");
  fs.writeFileSync(target, '{"v":0}');
  const clock = manualClock(Date.parse("2026-01-01T00:00:00Z"));
  const store = new AiConfigSnapshotStore(dataDir, clock);

  await store.recordFile({ realPath: target, logicalPath: "~/.claude/settings.json", scope: "user", content: '{"v":0}' });
  await clock.advance(1000);
  await store.recordFile({ realPath: target, logicalPath: "~/.claude/settings.json", scope: "user", content: '{"v":1}' });

  await clock.advance(SNAPSHOT_TTL_MS + 24 * 3600 * 1000);
  // cleanup() を呼ばなくても期限切れ通常写しは list() から落ちる（ファイルがある間は initial のみ残る）
  assert.equal(store.list(target).length, 1);
  assert.equal(store.list(target)[0]!.initial, true);

  // 実体が消えたら cleanup() 前でも 30 日超過の写しは無効になる
  fs.unlinkSync(target);
  assert.equal(store.list(target).length, 0);
  assert.equal(store.hasSnapshot(target), false);

  // readDirSnapshot に任意の相対トラバーサル ID や未登録 ID を渡しても読まない
  fs.writeFileSync(path.join(dataDir, "file-snapshots", "ai-config", "evil.dir.json"), JSON.stringify({ files: [{ rel: "x", content: "pwn" }], unrestorable: [] }));
  assert.equal(await store.readDirSnapshot(target, "../../evil"), null);
  assert.equal(await store.readDirSnapshot(target, "dir-nonexistent"), null);
});
