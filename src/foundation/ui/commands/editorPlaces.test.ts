import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { fixedKey, localKey, type Command, type KeyEntry } from "./index";
import { editorKeyTurn, editorPlacesAt, registerEditorPlaces } from "./editorPlaces";

const command = (id: string, keys: string): Command => ({ id, title: id, keys, run: () => {} });
const key = (k: string, mods: { metaKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

const EDITORS = ["ファイルのエディタ", "ノートの本文"];
const back = command("navigation.back", "mod+[");
const palette = command("palette.open", "mod+k");
const saveAll = command("document.saveAll", "shift+mod+s");
const outdent = fixedKey({ id: "editor.outdent", title: "字下げを戻す", keys: "mod+[", where: EDITORS, shadowsEverywhere: true });
const find = fixedKey({ id: "editor.find", title: "エディタの中を検索", keys: "mod+f", where: "ノートの本文" });
const save = localKey({ id: "document.save", title: "保存", keys: "mod+s", where: "ノート・ファイル・表" });
const run = localKey({ id: "database.run", title: "流す", keys: "mod+Enter", where: "SQL の入力欄" });
const list: KeyEntry[] = [back, palette, saveAll, outdent, find, save, run];

test("エディタの中のキー: エディタだけが受けるキーは editor、その場所のキーは place、ほかはどこでも効くキーを先に（null）", () => {
  const note = ["ノートの本文", "ノート・ファイル・表"];
  assert.equal(editorKeyTurn(key("[", { metaKey: true }), note, list, {}, true), "editor");
  assert.equal(editorKeyTurn(key("f", { metaKey: true }), note, list, {}, true), "place");
  assert.equal(editorKeyTurn(key("s", { metaKey: true }), note, list, {}, true), "place");
  assert.equal(editorKeyTurn(key("k", { metaKey: true }), note, list, {}, true), null);
  assert.equal(editorKeyTurn(key("s", { metaKey: true, shiftKey: true }), note, list, {}, true), null);
  // ほかの場所のキー（SQL の入力欄の ⌘Enter）は、ノートの本文では見ない
  assert.equal(editorKeyTurn(key("Enter", { metaKey: true }), note, list, {}, true), null);
  // ファイルのエディタには検索の固定のキーがない（変えられる files.find が別にある）
  assert.equal(editorKeyTurn(key("f", { metaKey: true }), ["ファイルのエディタ"], list, {}, true), null);
});

test("エディタの中のキー: その場所のキーは利用者が変えたいまのキーで見る（変えたら、元のキーはどこでも効くキーへ）", () => {
  const note = ["ノートの本文", "ノート・ファイル・表"];
  const overrides = { "document.save": ["mod+k"] };
  assert.equal(editorKeyTurn(key("k", { metaKey: true }), note, list, overrides, true), "place");
  assert.equal(editorKeyTurn(key("s", { metaKey: true }), note, list, overrides, true), null);
});

test("エディタの場所は、押した所を囲むいちばん内側の登録から読み、外したら読まない", () => {
  class FakeElement {
    constructor(readonly parentElement: FakeElement | null = null) {}
  }
  vi.stubGlobal("Element", FakeElement);
  const outer = new FakeElement();
  const inner = new FakeElement(new FakeElement(outer));
  const target = new FakeElement(inner);
  const offOuter = registerEditorPlaces(outer as unknown as Element, ["ノートの本文"]);
  assert.deepEqual(editorPlacesAt(target as unknown as EventTarget), ["ノートの本文"]);
  const offInner = registerEditorPlaces(inner as unknown as Element, ["SQL の入力欄"]);
  assert.deepEqual(editorPlacesAt(target as unknown as EventTarget), ["SQL の入力欄"]);
  offInner();
  offOuter();
  assert.equal(editorPlacesAt(target as unknown as EventTarget), null);
  assert.equal(editorPlacesAt(null), null);
});
