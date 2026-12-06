import assert from "node:assert/strict";
import { test } from "vitest";
import { fixedKey, localKey, type Command } from "@/foundation/ui/commands";
import type { EditorKeyList } from "@/features/settings/ui/points";
import { editorKeyNotesOf, editorKeyRowsOf, kickoffFirstOf, type LoadedEditorKeys } from "./editorKeysModel";

const list: EditorKeyList = { id: "test", label: "テストのエディタ", places: ["テストのエディタ"], order: 0, load: async () => [] };
const loaded: LoadedEditorKeys = {
  list,
  rows: [
    { id: "undo", title: "元に戻す", keys: ["mod+z"] },
    { id: "find", title: "検索", keys: ["mod+f"] },
    { id: "comment", title: "コメントにする", keys: ["mod+/", "mod+k mod+c"] },
  ],
};
const palette: Command = { id: "palette.open", title: "検索・移動", keys: "mod+k", run: () => {} };
const find = localKey({ id: "test.find", title: "エディタの中を探す", keys: "mod+f", where: "テストのエディタ" });
const otherPlace = localKey({ id: "test.other", title: "ほかの場所", keys: "mod+z", where: "ほかの欄" });
const fixed = fixedKey({ id: "test.fixed", title: "変えられない", keys: "mod+/", where: "テストのエディタ" });
const comment: Command = { id: "x.comment", title: "コメントを足す", keys: "mod+k mod+c", run: () => {} };
const help: Command = { id: "x.help", title: "ショートカットの一覧", keys: "mod+/", run: () => {} };
const clear: Command = { id: "x.clear", title: "選ぶのをやめる", keys: "Escape", when: () => false, run: () => {} };
const entries = [palette, find, otherPlace, fixed, comment, help, clear];

test("kickoffFirstOf: エディタの中でそのキーに先に動く Kickoff の操作（その場所の項目のキーはエディタに任せ、なければどこでも効く操作。ほかの場所は見ない）", () => {
  assert.equal(kickoffFirstOf("mod+f", "テストのエディタ", entries, {}), find);
  assert.equal(kickoffFirstOf("mod+k mod+c", "テストのエディタ", entries, {}), comment);
  assert.equal(kickoffFirstOf("mod+z", "テストのエディタ", entries, {}), null);
  // その場所の変えられないキー（エディタ自身のキー）は、どこでも効く操作（⌘/ の一覧）より先にエディタが動く
  assert.equal(kickoffFirstOf("mod+/", "テストのエディタ", entries, {}), null);
  // when で文字を打つ欄を外す操作は、エディタの中では動かない
  assert.equal(kickoffFirstOf("Escape", "テストのエディタ", entries, {}, (command) => command.when?.({ window: "main", route: null, projectId: null }) ?? true), null);
  assert.equal(kickoffFirstOf("Escape", "テストのエディタ", entries, {}), clear);
  // いまのキー（付け替えたキー）で見る
  assert.equal(kickoffFirstOf("mod+f", "テストのエディタ", entries, { "test.find": ["mod+g"] }), null);
});

test("editorKeyRowsOf: 行のチップと、キーが全部 Kickoff に取られるときの添え書き・絞り込み", () => {
  const rows = editorKeyRowsOf(loaded, entries, {}, "", "all", undefined, true);
  assert.deepEqual(
    rows.map((r) => [r.row.id, r.chips.map((c) => c.label), r.note]),
    [
      ["undo", ["⌘Z"], null],
      ["find", ["⌘F"], "エディタの中では Kickoff の「エディタの中を探す」が先に動くので動きません"],
      // ほかのキー（⌘/）で動くなら添えない
      ["comment", ["⌘/", "⌘K ⌘C"], null],
    ],
  );
  // 探さないときは合った所を持たない
  assert.equal(rows.at(0)?.found, null);
  // 名前で探す・キーで探す（1 つのキーで、それを含む 2 つ続けるキーも）
  assert.deepEqual(
    editorKeyRowsOf(loaded, entries, {}, "元に", "all", undefined, true).map((r) => r.row.id),
    ["undo"],
  );
  const byKey = editorKeyRowsOf(loaded, entries, {}, "⌘K", "key", undefined, true);
  assert.deepEqual(
    byKey.map((r) => r.row.id),
    ["comment"],
  );
  // 合ったチップ（2 つ目の ⌘K ⌘C）の、合った 1 つ目にだけ印
  assert.deepEqual([...(byKey.at(0)?.found?.chips ?? [])], [[1, [[0, 2]]]]);
  // 読めなかったエディタは行なし
  assert.deepEqual(editorKeyRowsOf({ list, rows: null }, entries, {}, "", "all", undefined, true), []);
  // 場所が 2 つで、片方の場所だけで Kickoff のキーが先に動くなら、その場所の名前を添える
  const twoPlaces = { list: { ...list, places: ["テストのエディタ", "もう 1 つの欄"] }, rows: [{ id: "find", title: "検索", keys: ["mod+f"] }] };
  assert.equal(
    editorKeyRowsOf(twoPlaces, entries, {}, "", "all", undefined, true).at(0)?.note,
    "テストのエディタでは Kickoff の「エディタの中を探す」が先に動くので動きません",
  );
});

test("editorKeyNotesOf: キーを付けたとき、エディタの中で動かなくなるエディタのキーを知らせる（付けたあとに先に動くのがその操作のときだけ。1 つ目が同じキーも）", () => {
  const notes = (entry: (typeof entries)[number], keys: string[], lists = [loaded]) => editorKeyNotesOf(entry, keys, lists, entries, {}, undefined, true);
  const note = (title: string, key: string) => `テストのエディタの「${title}」（${key}。エディタのキー）は、エディタの中ではこちらが先に動くので動かなくなります`;
  assert.deepEqual(notes(palette, ["mod+z"]), [note("元に戻す", "⌘Z")]);
  assert.deepEqual(notes(palette, ["mod+k mod+c"]), [note("コメントにする", "⌘K ⌘C")]);
  // 2 つ続けるキーの 1 つ目が、エディタの 1 回押しのキーと同じ（⌘Z のあとを待ち始めるので、エディタの ⌘Z は動かない）
  assert.deepEqual(notes(palette, ["mod+z mod+x"]), [note("元に戻す", "⌘Z")]);
  // ほかの場所の操作・エディタにないキー・エディタ自身のキーが先に動くキー（⌘/）は知らせない
  assert.deepEqual(notes(otherPlace, ["mod+z"]), []);
  assert.deepEqual(notes(palette, ["mod+j"]), []);
  assert.deepEqual(notes(palette, ["mod+/"]), []);
  // まだ読み込んでいない・読めなかったエディタは見ない
  assert.deepEqual(notes(palette, ["mod+z"], [{ list, rows: null }]), []);
});

test("kickoffFirstOf: どこでも効く 2 つ続けるキーの 1 つ目と同じなら、エディタのキー（1 回押しも 2 つ続けるキーも）より先に Kickoff が待ち始める", () => {
  const starts: Command = { id: "x.starts", title: "続けるキー", keys: "mod+e mod+s", run: () => {} };
  assert.equal(kickoffFirstOf("mod+e", "テストのエディタ", [starts], {}), starts);
  assert.equal(kickoffFirstOf("mod+e mod+u", "テストのエディタ", [starts], {}), starts);
  // 1 回押しの ⌘K（検索・移動）が、エディタの ⌘K で始まるキーより先に動く
  assert.equal(kickoffFirstOf("mod+k mod+u", "テストのエディタ", [palette], {}), palette);
});
