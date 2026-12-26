// まだ要る引っ越しの控え
import assert from "node:assert/strict";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { neededBackups } from "./holds";
import { openRecord, type MovePhase } from "./record";

test("動かしている・戻している途中と、直しの済んでいない単位の控えだけが要る。記録を読めなければ全部", async () => {
  const record = await openRecord(tempDir(), () => 0);
  const save = (backup: string, phase: MovePhase, starts: number) => record.save(backup, { phase, starts, steps: [], areas: [], before: [], trash: [], conflicts: [], backup, updated_at: "" });
  await save("moving", "moving", 0);
  await save("undoing", "undoing", 1);
  await save("fixing", "moved", 1);
  await save("done", "moved", 0);
  await save("undone", "undone", 1);
  assert.deepEqual(neededBackups({ record, failed: null }), ["moving", "undoing", "fixing"]);
  assert.equal(neededBackups({ record: null, failed: "読めません" }), "all");
});
