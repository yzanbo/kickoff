import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorkplaceCarry, WorkplaceMoveReason, WorkplaceRef } from "@shared/chat/chatEvent";
import { carryLines } from "@shared/workplaceMove/carryNotes";
import { workplaceMoveNote } from "@shared/workplaceMove/workplaceMoves";
import { carryLabel, pendingCarryOf } from "./carry";

const at = (dir: string): WorkplaceRef => ({ project_id: 1, worktree_path: dir === "/app" ? null : dir, branch: null, dir });
const conflict: WorkplaceCarry = { unresolved: [{ path: "a.ts", hash: "1" }], blocked: [{ path: "new.ts", hash: "2" }], unstaged: true, backup: "abc" };
const move = (id: number, from: string, to: string, carry?: WorkplaceCarry, reason: WorkplaceMoveReason = "user") => ({ id, data: { from: at(from), to: at(to), reason, ...(carry ? { carry } : {}) } });

test("ぶつかった変更は、その作業フォルダで最後まで終わった作業があるまで伝える", () => {
  const moves = [move(10, "/app", "/wt", conflict)];
  assert.equal(pendingCarryOf(moves, [], "/wt"), conflict);
  assert.equal(pendingCarryOf(moves, [20], "/wt"), null);
  assert.equal(pendingCarryOf(moves, [], "/app"), null, "いまは別の場所にいる");
});

test("ほかの場所へ移って戻っても伝える。ほかの場所で終わった作業は数えない", () => {
  const moves = [move(10, "/app", "/wt", conflict), move(20, "/wt", "/app"), move(30, "/app", "/wt")];
  assert.equal(pendingCarryOf(moves, [25], "/wt"), conflict);
  assert.equal(pendingCarryOf(moves, [15], "/wt"), null);
  assert.equal(pendingCarryOf(moves, [35], "/wt"), null);
});

test("プロジェクトのフォルダを付け替えても、同じ作業場所として伝える", () => {
  assert.equal(pendingCarryOf([move(10, "/app", "/wt", conflict), move(20, "/wt", "/new/wt", undefined, "folder_moved")], [], "/new/wt"), conflict);
});

test("ステージが外れただけなら直すものはないので、移したことの知らせで 1 回だけ伝える", () => {
  const carry = { unresolved: [], blocked: [], unstaged: true, backup: "abc" };
  const only = move(10, "/app", "/wt", carry);
  assert.equal(pendingCarryOf([only], [], "/wt"), null);
  assert.match(workplaceMoveNote({ ...only.data, carried: true }), /もとからあるファイルのステージは外れています（git add していた新しいファイルは、ステージに入ったまま[\s\S]*git show abc\^2:/);
});

test("退避の名前に、チャットと移した先を入れる（改行はつめる）", () => {
  assert.equal(carryLabel({ id: 12, title: "設計\nの相談" }, "feat/x"), "Kickoff の控え: チャット #12「設計 の相談」の変更（→ feat/x）");
  assert.equal(carryLabel({ id: 12, title: "" }, "feat/x"), "Kickoff の控え: チャット #12の変更（→ feat/x）");
});

test("利用者に見せる文は、ぶつかったファイル・入らなかったファイル・ステージ・控えを挙げる", () => {
  const text = carryLines(conflict).join("。");
  for (const part of ["a.ts", "new.ts", "ステージ", "履歴の退避"]) assert.ok(text.includes(part), part);
});
