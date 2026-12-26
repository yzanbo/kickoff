import assert from "node:assert/strict";
import { test } from "vitest";
import { finishedNotice, interruptedNotice, type Finished } from "./removalText";
import type { StorageRemoveOutcome } from "./sources";
import type { JobState, StorageJob } from "./store";

const finished = (...kinds: StorageRemoveOutcome["kind"][]): Finished[] => kinds.map((kind) => ({ label: "x", outcome: kind === "kept" ? { kind, reason: "作業中" } : { kind } }));

test("消し終えた文: 件数・ゴミ箱で止まったもの・もうなかったもの", () => {
  const purge = (...kinds: StorageRemoveOutcome["kind"][]) => finishedNotice("purge", finished(...kinds)).text;
  assert.equal(purge("purged"), "消しました");
  assert.equal(purge("purged", "purged", "kept"), "3 件中 2 件を消しました");
  assert.equal(purge("purged", "trashed"), "2 件中 1 件を消し、1 件をゴミ箱に入れました");
  assert.equal(purge("trashed"), "ゴミ箱に入れました（完全には消していません）");
  assert.equal(purge("kept"), "消せませんでした");
  assert.equal(purge("kept", "kept"), "2 件とも消せませんでした");
  assert.equal(purge("gone"), "選んだものは、もうありませんでした");
  assert.equal(finishedNotice("trash", finished("trashed", "trashed", "gone")).text, "2 件中 2 件をゴミ箱に入れました");
  assert.equal(finishedNotice("trash", finished("trashed", "purged")).text, "2 件中 1 件を消し、1 件をゴミ箱に入れました");
  assert.deepEqual(finishedNotice("purge", [{ label: "x", outcome: { kind: "purged", note: "残ったこと" } }]).details, [{ label: "x", reason: "残ったこと" }]);
});

test("途中で終わったあとの文: 残ったものがなければ出さない", () => {
  const job = (...states: JobState[]): StorageJob => ({ kind: "chats", how: "purge", options: [], cleanups: [], targets: states.map((state, i) => ({ source: "s", id: String(i), label: "x", mark: null, state })) });
  assert.equal(interruptedNotice(job("done", "done")), null);
  assert.equal(interruptedNotice(job("done", "trashed", "trashed", "waiting"))?.text, "前に選んだ 4 件のうち、2 件がゴミ箱に、1 件がそのまま残っています");
  assert.equal(interruptedNotice(job("trashed", "done"))?.text, "前に選んだ 2 件のうち、1 件がゴミ箱に残っています");
  assert.equal(interruptedNotice(job("purging", "waiting"))?.text, "前に選んだ 2 件のうち、1 件がそのまま残っています。1 件は途中まで消えていて、元に戻せません（残りは自動で消します）");
  assert.equal(interruptedNotice(job("purging"))?.text, "前に選んだ 1 件のうち、1 件は途中まで消えていて、元に戻せません（残りは自動で消します）");
});
