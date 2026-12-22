import assert from "node:assert/strict";
import { test } from "vitest";
import { draftOf, freshAction, rebaseDocument, startDocument, statusAfterEdit } from "./documentState";

const file = { content: "本文", hash: "h1" };

test("startDocument: 書きかけの戻し方 3 通り（なし・同じ指紋は dirty・違う指紋は conflict）", () => {
  const base = file;
  assert.deepEqual(startDocument(file, null), { base, text: "本文", status: "saved", dropDraft: false });
  assert.deepEqual(startDocument(file, { text: "書きかけ", hash: "h1" }), { base, text: "書きかけ", status: "dirty", dropDraft: false });
  // ほかで変わっていたら、保存の元の指紋は書き始めたときのまま（⌘S が黙って上書きしない）
  assert.deepEqual(startDocument(file, { text: "書きかけ", hash: "h0" }), { base: { content: "本文", hash: "h0" }, text: "書きかけ", status: "conflict", dropDraft: false });
  // 書きかけが読み込んだ中身と同じなら、保存済みとして残りを消す
  assert.deepEqual(startDocument(file, { text: "本文", hash: "h0" }), { base, text: "本文", status: "saved", dropDraft: true });
});

test("statusAfterEdit: 保存したものと同じに戻れば saved、conflict は選ぶまでそのまま", () => {
  assert.equal(statusAfterEdit("saved", "本文２", file), "dirty");
  assert.equal(statusAfterEdit("dirty", "本文", file), "saved");
  assert.equal(statusAfterEdit("conflict", "本文", file), "conflict");
});

test("freshAction: ほかで変わったら、書きかけがなければ読み直し、あれば conflict", () => {
  assert.equal(freshAction(file, "書きかけ", { content: "本文", hash: "h1" }), "none");
  assert.equal(freshAction(file, "本文", { content: "外で", hash: "h2" }), "reload");
  assert.equal(freshAction(file, "書きかけ", { content: "外で", hash: "h2" }), "conflict");
  // 書いた文と同じ中身が届いた（もう片方で保存した）ら、ぶつかったことにしない
  assert.equal(freshAction(file, "書きかけ", { content: "書きかけ", hash: "h2" }), "adopt");
  // 書きかけを戻して conflict のとき、外の変更が書き始めたときの中身に戻った
  assert.equal(freshAction({ content: "外で", hash: "h1" }, "書きかけ", { content: "本文", hash: "h1" }), "adopt");
});

test("draftOf: 保存したものと同じなら残さない", () => {
  assert.equal(draftOf("本文", file), null);
  assert.deepEqual(draftOf("書きかけ", file), { text: "書きかけ", hash: "h1" });
});

test("rebaseDocument: 保存の元が当てる前か後の指紋のときだけ、元と書きかけに当てて元の指紋を新しくする。届いた中身がその指紋なら conflict を解く", () => {
  const add = (t: string) => (t.includes("足した") ? t : `${t}\n足した`);
  const clean = rebaseDocument({ base: file, text: "本文", status: "saved", loadedHash: "h1" }, add, "h1", "h2");
  assert.deepEqual(clean, { base: { content: "本文\n足した", hash: "h2" }, text: "本文\n足した", status: "saved", changedOnDisk: false });
  // 書きかけは残したまま当てる（繰り返しても二重にならない）
  const dirty = rebaseDocument({ base: { content: "本文\n足した", hash: "h2" }, text: "直した本文\n足した", status: "dirty", loadedHash: "h2" }, add, "h1", "h2");
  assert.equal(dirty?.text, "直した本文\n足した");
  assert.equal(dirty?.status, "dirty");
  // 先に外の変更の知らせで conflict になっていても、届いた中身がこの書き込みのあとなら解く
  assert.equal(rebaseDocument({ base: file, text: "直した", status: "conflict", loadedHash: "h2" }, add, "h1", "h2")?.status, "dirty");
  assert.equal(rebaseDocument({ base: file, text: "直した", status: "conflict", loadedHash: "h3" }, add, "h1", "h2")?.status, "conflict");
  // 指紋のつながりが切れていれば当てない
  assert.equal(rebaseDocument({ base: { content: "x", hash: "h9" }, text: "x", status: "saved", loadedHash: "h9" }, add, "h1", "h2"), null);
});
