import assert from "node:assert/strict";
import { test } from "vitest";
import type { FileRestorePlan, RestoreFile } from "@shared/chat/fileRestore";
import { canRestore, chosenElsewhere, hasFileLists, restoreHeading, restoreMessage } from "./fileRestoreModel";

const file = (name: string, change: RestoreFile["change"] = "modified"): RestoreFile => ({ path: `/w/${name}`, name, change });
const plan = (patch: Partial<FileRestorePlan> = {}): FileRestorePlan => ({ files: [], changed_elsewhere: [], skipped: [], missing_workplaces: [], insertions: 0, deletions: 0, ...patch });

test("一覧を出すか: 戻すもの・ほかから変わったもの・控えなかったもの・もうない作業場所のどれかがあれば出す", () => {
  assert.equal(hasFileLists(plan()), false);
  assert.equal(hasFileLists(plan({ skipped: ["/w/big.bin"] })), true);
  assert.equal(hasFileLists(plan({ missing_workplaces: ["/gone"] })), true);
  assert.equal(hasFileLists(plan({ changed_elsewhere: [file("a.txt")] })), true);
});

test("ほかから変わったファイルは選んだものだけを一覧の順で戻し、戻すものがなければ押せない", () => {
  const p = plan({ changed_elsewhere: [file("a.txt"), file("b.txt", "deleted")] });
  assert.deepEqual(chosenElsewhere(p, new Set(["/w/b.txt", "/w/a.txt", "/w/stale.txt"])), ["/w/a.txt", "/w/b.txt"]);
  assert.equal(canRestore(p, new Set()), false);
  assert.equal(canRestore(p, new Set(["/w/b.txt"])), true);
  assert.equal(canRestore(plan({ files: [file("c.txt", "added")] }), new Set()), true);
});

test("見出しと本文: 行の増減は戻すファイルの量。送り直す前は、戻せるものがあるかで文を変える", () => {
  assert.equal(restoreHeading(plan({ files: [file("a.txt"), file("n.txt", "added")], insertions: 3, deletions: 12 })), "戻すファイル（2 個。戻すと +3 −12 行）");
  assert.equal(restoreHeading(plan()), "戻すファイルはありません");
  assert.match(restoreMessage("send", plan({ files: [file("a.txt")] })), /戻せます/);
  assert.match(restoreMessage("send", plan({ skipped: ["/w/big.bin"] })), /戻せるものはありません/);
  assert.match(restoreMessage("files", plan({ files: [file("a.txt")] })), /会話はそのまま/);
});
