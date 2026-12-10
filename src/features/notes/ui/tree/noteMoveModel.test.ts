import assert from "node:assert/strict";
import { test } from "vitest";
import { canDropNotes, canTransferNotes, createOncePerMove, crossMoves, foldersAfterTransfer, foldersShowing, noteDragOf, noteMoveKey } from "./noteMoveModel";

const notes = (projectId: number) => ({ projectId, area: "notes" }) as const;
const hidden = (projectId: number) => ({ projectId, area: "ai_hidden" }) as const;

test("canDropNotes: 同じ欄では自分自身・自分の中・いまあるフォルダへ落とせず、ほかの欄からはどのフォルダへも落とせる", () => {
  const same = { ...notes(1), paths: ["設計", "メモ.md"] };
  assert.equal(canDropNotes(same, notes(1), "設計"), false);
  assert.equal(canDropNotes(same, notes(1), "設計/DB"), false);
  assert.equal(canDropNotes({ ...notes(1), paths: ["設計/DB.md"] }, notes(1), "設計"), false);
  assert.equal(canDropNotes({ ...notes(1), paths: ["設計/DB.md"] }, notes(1), ""), true);
  assert.equal(canDropNotes(same, notes(2), "設計"), true);
  assert.equal(canDropNotes(same, notes(2), ""), true);
  // 何を運んでいるか分からないとき（ほかのウィンドウから）は落とせることにする
  assert.equal(canDropNotes(null, notes(1), "設計"), true);
});

test("canDropNotes: 隠しフォルダの中へは、どこから運んできても落とせない", () => {
  assert.equal(canDropNotes({ ...notes(1), paths: ["メモ.md"] }, notes(1), ".git"), false);
  assert.equal(canDropNotes({ ...notes(2), paths: ["メモ.md"] }, notes(1), "設計/.cache"), false);
  assert.equal(canDropNotes(null, notes(1), ".git"), false);
});

test("canTransferNotes: ふつうのノートどうしはどの欄へも、AI に見せないノートは同じプロジェクトのふつうのノートとの間だけ", () => {
  assert.equal(canTransferNotes(notes(1), notes(2)), true);
  assert.equal(canTransferNotes(notes(1), hidden(1)), true);
  assert.equal(canTransferNotes(hidden(1), notes(1)), true);
  assert.equal(canTransferNotes(hidden(1), hidden(2)), false);
  assert.equal(canTransferNotes(notes(1), hidden(2)), false);
  assert.equal(canTransferNotes(hidden(1), notes(2)), false);
  assert.equal(canDropNotes({ ...hidden(1), paths: ["a.md"] }, hidden(2), ""), false);
  // 同じ欄の中は AI に見せないノートでも動かせる
  assert.equal(canDropNotes({ ...hidden(1), paths: ["a.md"] }, hidden(1), "設計"), true);
  // 置き場をまたぐときは、どのフォルダへも落とせる（同じ名前はコアが断る）
  assert.equal(canDropNotes({ ...notes(1), paths: ["a.md"] }, hidden(1), ""), true);
});

test("crossMoves: フォルダとその中を両方選んでいればフォルダだけを、行き先のフォルダの下の同じ名前へ", () => {
  assert.deepEqual(crossMoves(["設計", "設計/DB.md", "メモ/案.md"], "受け取り"), [
    { from: "設計", to: "受け取り/設計" },
    { from: "メモ/案.md", to: "受け取り/案.md" },
  ]);
  assert.deepEqual(crossMoves(["メモ/案.md"], ""), [{ from: "メモ/案.md", to: "案.md" }]);
});

test("foldersAfterTransfer: 元の欄からは動かしたものと中を外し、行き先には付け替えたものと親を足す", () => {
  const next = foldersAfterTransfer(["設計", "設計/DB", "日記"], ["受け取り"], "設計", "受け取り/a/設計");
  assert.deepEqual(next.from, ["日記"]);
  assert.deepEqual(next.to, ["受け取り", "受け取り/a/設計", "受け取り/a/設計/DB", "受け取り/a"]);
  // 覚えのパスは置き場を含めた noteKeyPath。AI に見せないノートの根（.ai_hidden）は開くフォルダに入れない
  const hiddenNext = foldersAfterTransfer([".ai_hidden/控え", ".ai_hidden/控え/x"], [], ".ai_hidden/控え", ".ai_hidden/受け/控え");
  assert.deepEqual(hiddenNext.to, [".ai_hidden/受け/控え", ".ai_hidden/受け/控え/x", ".ai_hidden/受け"]);
});

test("foldersShowing: ノートを見せる親のフォルダを同じ置き場のキーで返し、置き場の根は入れない", () => {
  assert.deepEqual(foldersShowing("設計/DB/表.md"), ["設計", "設計/DB"]);
  assert.deepEqual(foldersShowing(".ai_hidden/控え/銀行.md"), [".ai_hidden/控え"]);
  assert.deepEqual(foldersShowing(".ai_hidden/鍵.md"), []);
  assert.deepEqual(foldersShowing("メモ.md"), []);
});

test("createOncePerMove: 同じ動かしを画面の操作の直後とコアの知らせから受けても、先の 1 回だけ通す（違う動かしは別々に通す）", () => {
  const once = createOncePerMove();
  const a = noteMoveKey({ projectId: 1, from: "案.md", to: "メモ/案.md", toProjectId: 1 });
  const across = noteMoveKey({ projectId: 1, from: "案.md", to: "メモ/案.md", toProjectId: 2 });
  assert.notEqual(a, across);
  assert.equal(once(a), true);
  assert.equal(once(across), true);
  assert.equal(once(a), false);
  // 2 回受けたあとに同じ動かしをもう一度したら、また先の 1 回を通す
  assert.equal(once(a), true);
  assert.equal(once(a), false);
});

test("noteDragOf: 運んでいるノートの形だけを読み、置き場が分からなければふつうのノート・文字でないパスは外す", () => {
  assert.deepEqual(noteDragOf({ projectId: 3, area: "ai_hidden", paths: ["設計/画面.md"] }), { projectId: 3, area: "ai_hidden", paths: ["設計/画面.md"] });
  assert.deepEqual(noteDragOf({ projectId: 3, area: "unknown", paths: ["a.md", 1] }), { projectId: 3, area: "notes", paths: ["a.md"] });
  assert.equal(noteDragOf({ projectId: 3, paths: [] }), undefined);
  assert.equal(noteDragOf({ projectId: "3", paths: ["a.md"] }), undefined);
  assert.equal(noteDragOf(null), undefined);
});
