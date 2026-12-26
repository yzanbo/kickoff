import assert from "node:assert/strict";
import { test } from "vitest";
import { finishedNotice, finishedOf, interruptedNotice, type Finished, type LeftCounts } from "./removalText";
import type { StorageRemoveOutcome } from "./sources";
import type { JobState, JobTarget } from "./store";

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
  const partly: Finished = { label: "x", outcome: { kind: "kept", reason: "権限", partly: "stopped" } };
  assert.deepEqual([[partly], [partly, partly], [partly, ...finished("purged")]].map((f) => finishedNotice("purge", f).text), ["途中まで消しました", "2 件とも、途中まで消しました", "2 件中 1 件を消しました"]);
  assert.deepEqual(finishedNotice("purge", [{ label: "x", outcome: { kind: "purged", note: "残ったこと" } }]).details, [{ label: "x", reason: "残ったこと" }]);
});

test("途中で終わったあとの文: 残ったものも、残した理由もなければ出さない", () => {
  const target = (state: JobState, outcome: StorageRemoveOutcome | null = null): JobTarget => ({ source: "s", id: "1", label: "x", mark: null, state, trash_id: null, outcome });
  const text = (targets: JobTarget[], counts: Partial<LeftCounts>, how: "trash" | "purge" = "purge") => interruptedNotice({ how, targets }, { trashed: 0, whole: 0, resuming: 0, partial: 0, ...counts });
  const purged = target("done", { kind: "purged" });
  assert.equal(text([purged, target("waiting")], {}), null);
  assert.equal(text([purged, target("trashed"), target("trashed"), target("waiting")], { trashed: 2, whole: 1 })?.text, "前に選んだ 4 件のうち、2 件がゴミ箱に、1 件がそのまま残っています");
  assert.equal(text([target("trashed"), purged], { trashed: 1 })?.text, "前に選んだ 2 件のうち、1 件がゴミ箱に残っています");
  assert.equal(text([target("trashed"), target("waiting")], { resuming: 1, whole: 1 })?.text, "前に選んだ 2 件のうち、1 件がそのまま残っています。1 件は途中まで消えていて、元に戻せません（残りは自動で消します）");
  assert.equal(text([target("purging")], { partial: 1 })?.text, "前に選んだ 1 件のうち、1 件は途中まで消えていることがあります（残りは、もう一度選ぶと消せます）");
  // 終わる前に残すと決めたもの・ゴミ箱で止めたものも、理由と一緒に伝える
  const kept = text([target("done", { kind: "kept", reason: "作業中" }), target("done", { kind: "trashed", note: "コミットあり" }), target("waiting")], { whole: 1 });
  assert.equal(kept?.text, "前に選んだ 3 件のうち、1 件がゴミ箱に、2 件がそのまま残っています");
  assert.deepEqual(kept?.details.map((d) => d.reason), ["作業中", "コミットあり"]);
  // 途中まで消えたものを「そのまま」と言わない
  const partly = (["resuming", "stopped"] as const).map((p) => target("done", { kind: "kept", reason: "権限", partly: p }));
  assert.equal(text(partly, {})?.text, "前に選んだ 2 件のうち、1 件は途中まで消えていて、元に戻せません（残りは自動で消します）。1 件は途中まで消えていることがあります（残りは、もう一度選ぶと消せます）");
  assert.equal(text([target("done", { kind: "purged", note: "戻せませんでした" })], {})?.text, "前に選んだものを消しました。済まなかったことがあります");
});

test("途中で止まったときの結果: 済まなかったものは、その理由で残ったとする", () => {
  const targets: JobTarget[] = [
    { source: "s", id: "1", label: "a", mark: null, state: "done", trash_id: null, outcome: { kind: "purged" } },
    { source: "s", id: "2", label: "b", mark: null, state: "waiting", trash_id: null, outcome: null },
  ];
  assert.deepEqual(finishedOf({ targets }), [{ label: "a", outcome: { kind: "purged" } }]);
  assert.deepEqual(finishedOf({ targets }, "ディスク")[1], { label: "b", outcome: { kind: "kept", reason: "ディスク" } });
  const after = (state: JobState, trash_id: string | null) => finishedOf({ targets: [{ ...targets[1], state, trash_id }] }, "ディスク")[0].outcome;
  assert.deepEqual(after("purging", null), { kind: "kept", reason: "途中まで消えていることがあります（ディスク）", partly: "stopped" });
  assert.deepEqual(after("trashed", "t"), { kind: "trashed", note: "ゴミ箱に入れましたが、そのあとで失敗しました（ディスク）" });
});
