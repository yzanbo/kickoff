import assert from "node:assert/strict";
import { test } from "vitest";
import { makeCandidateItem, makeTaskBoard } from "@shared/tasks/testing";
import { boardView } from "./boardModel";
import { afterCreated, afterPendingRename, isEditShown, isOnBoard, movedMenuTarget, opensDocument, renamedCandidatePath, retryName } from "./candidateEditModel";

test("renamedCandidatePath: 同じフォルダの中のまま最後の名前だけを変える。使える形にそろえて前と同じ・空なら変えない", () => {
  assert.equal(renamedCandidatePath("candidate", "画面/案.md", "通知:音"), "画面/通知-音.md");
  assert.equal(renamedCandidatePath("folder", "画面/奥", "a/b"), "画面/a-b");
  assert.equal(renamedCandidatePath("candidate", "案.md", "長".repeat(200)), `${"長".repeat(80)}.md`);
  assert.equal(renamedCandidatePath("candidate", "画面/案.md", " 案 "), null);
  assert.equal(renamedCandidatePath("folder", "画面/奥", "奥"), null);
  for (const typed of [" ", "..", ". ."]) assert.equal(renamedCandidatePath("folder", "画面/奥", typed), null);
});

test("afterPendingRename: 名前が変わったら頼まれたパスを読み替え、同じ名前で断られたらやめ、変えなかったならそのまま続ける", () => {
  const renamed = { result: "renamed", from: "画面", to: "見た目" } as const;
  assert.deepEqual(afterPendingRename(renamed, "画面/奥"), { stop: false, path: "見た目/奥" });
  assert.deepEqual(afterPendingRename(renamed, "画面案"), { stop: false, path: "画面案" });
  assert.deepEqual(afterPendingRename(renamed, null), { stop: false, path: null });
  assert.deepEqual(afterPendingRename({ result: "taken" }, "画面"), { stop: true });
  assert.deepEqual(afterPendingRename({ result: "kept" }, "画面"), { stop: false, path: "画面" });
});

test("retryName: 断られて開き直した欄を、そのまま Enter で決めたときだけ、もう一度確かめる。空にした・ほかの所・Esc なら終える", () => {
  const taken = { initial: "同じ名前" };
  assert.equal(retryName(taken, "commit", "同じ名前"), "同じ名前");
  assert.equal(retryName(taken, "commit", ""), null);
  assert.deepEqual([retryName(taken, "blur", "同じ名前"), retryName(taken, "cancel", "同じ名前")], [null, null]);
  assert.equal(retryName({}, "commit", "案"), null);
});

test("opensDocument: .md を開くのは、作った候補を Enter で決めたときだけ", () => {
  const made = { kind: "candidate", created: true } as const;
  assert.equal(opensDocument(made, "commit"), true);
  assert.deepEqual([opensDocument(made, "blur"), opensDocument(made, "cancel")], [false, false]);
  assert.deepEqual([opensDocument({ ...made, kind: "folder" }, "commit"), opensDocument({ ...made, created: false }, "commit")], [false, false]);
});

test("afterCreated: 待つ間に離れたら画面を変えず、ほかの行を書き始めていたら、フォルダを開く所まで", () => {
  assert.equal(afterCreated({ here: true, writing: false }), "write");
  assert.equal(afterCreated({ here: true, writing: true }), "show");
  assert.deepEqual([afterCreated({ here: false, writing: false }), afterCreated({ here: false, writing: true })], ["leave", "leave"]);
});

test("isOnBoard: 一覧にある候補・フォルダだけ。種類が違えばない。一覧がまだなら、あるとみなす", () => {
  const board = makeTaskBoard({ candidates: [makeCandidateItem("画面/案.md")], candidate_headings: ["画面"] });
  assert.deepEqual([isOnBoard(board, "candidate", "画面/案.md"), isOnBoard(board, "folder", "画面")], [true, true]);
  assert.deepEqual([isOnBoard(board, "candidate", "案.md"), isOnBoard(board, "folder", "前の名前"), isOnBoard(board, "folder", "画面/案.md")], [false, false, false]);
  assert.equal(isOnBoard(undefined, "folder", "画面"), true);
});

test("isEditShown: 一覧にある行だけ出ている。待っている間は決めず、「タスク」のタブ・1 件の画面では出ていない", () => {
  const board = makeTaskBoard({ candidates: [makeCandidateItem("画面/案.md"), makeCandidateItem("済.md", { state: "done" })], candidate_headings: ["画面", "画面/奥"] });
  const view = boardView(board, null);
  const shown = (kind: "candidate" | "folder", path: string) => isEditShown({ kind, path }, "candidates", view);
  assert.deepEqual([shown("candidate", "画面/案.md"), shown("candidate", "済.md"), shown("folder", "画面/奥")], [true, true, true]);
  assert.deepEqual([shown("candidate", "ない.md"), shown("folder", "画面/ない"), shown("folder", "画面/案.md")], [false, false, false]);
  const row = { kind: "candidate", path: "画面/案.md" } as const;
  assert.equal(isEditShown(row, "candidates", null), null);
  assert.deepEqual([isEditShown(row, "tasks", view), isEditShown(row, "detail", view)], [false, false]);
  assert.equal(isEditShown(row, "search", boardView(board, { tasks: [], candidates: ["画面/案.md"] })), true);
  assert.equal(isEditShown(row, "search", boardView(board, { tasks: [], candidates: [] })), false);
});

test("movedMenuTarget: 名前の変わったフォルダと、その中の候補・フォルダのメニューだけを替える", () => {
  assert.deepEqual(movedMenuTarget({ kind: "folder", heading: "画面/奥" }, "画面", "見た目"), { kind: "folder", heading: "見た目/奥" });
  const moved = movedMenuTarget({ kind: "candidate", item: makeCandidateItem("画面/案.md") }, "画面", "見た目");
  assert.equal(moved?.kind === "candidate" ? moved.item.path : null, "見た目/案.md");
  assert.equal(movedMenuTarget({ kind: "folder", heading: "画面案" }, "画面", "見た目"), null);
  assert.equal(movedMenuTarget({ kind: "candidates" }, "画面", "見た目"), null);
});
