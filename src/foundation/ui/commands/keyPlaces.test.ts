import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { fixedKey, localKey, type Command, type KeyEntry } from "./index";
import { keyPlacesAt, partKeyTurn, registerKeyPlaces } from "./keyPlaces";

const command = (id: string, keys: string): Command => ({ id, title: id, keys, run: () => {} });
const key = (k: string, mods: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}, target: unknown = null) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
  target: target as EventTarget | null,
});

const EDITORS = ["ファイルのエディタ", "ノートの本文"];
const back = command("navigation.back", "mod+[");
const palette = command("palette.open", "mod+k");
const saveAll = command("document.saveAll", "shift+mod+s");
const outdent = fixedKey({ id: "editor.outdent", title: "字下げを戻す", keys: "mod+[", where: EDITORS, shadowsEverywhere: true });
const find = fixedKey({ id: "editor.find", title: "エディタの中を検索", keys: "mod+f", where: "ノートの本文" });
const save = localKey({ id: "document.save", title: "保存", keys: "mod+s", where: ["ノートの本文", "ファイルのエディタ"], whereLabel: "ノート・ファイル" });
const run = localKey({ id: "database.run", title: "流す", keys: "mod+Enter", where: "SQL の入力欄" });
const list: KeyEntry[] = [back, palette, saveAll, outdent, find, save, run];

test("部品の中のキー: 部品だけが受けるキーは part、その場所のキーは place、ほかはどこでも効くキーを先に（null）", () => {
  const note = ["ノートの本文"];
  assert.equal(partKeyTurn(key("[", { metaKey: true }), note, list, {}, true), "part");
  assert.equal(partKeyTurn(key("f", { metaKey: true }), note, list, {}, true), "place");
  assert.equal(partKeyTurn(key("s", { metaKey: true }), note, list, {}, true), "place");
  assert.equal(partKeyTurn(key("k", { metaKey: true }), note, list, {}, true), null);
  assert.equal(partKeyTurn(key("s", { metaKey: true, shiftKey: true }), note, list, {}, true), null);
  // ほかの場所のキー（SQL の入力欄の ⌘Enter）は、ノートの本文では見ない
  assert.equal(partKeyTurn(key("Enter", { metaKey: true }), note, list, {}, true), null);
  // ファイルのエディタには検索の固定のキーがない（変えられる files.find が別にある）。保存は 2 か所で効く
  assert.equal(partKeyTurn(key("f", { metaKey: true }), ["ファイルのエディタ"], list, {}, true), null);
  assert.equal(partKeyTurn(key("s", { metaKey: true }), ["ファイルのエディタ"], list, {}, true), "place");
});

test("部品の中のキー: その場所のキーは利用者が変えたいまのキーで見る（変えたら、元のキーはどこでも効くキーへ）", () => {
  const note = ["ノートの本文"];
  const overrides = { "document.save": ["mod+k"] };
  assert.equal(partKeyTurn(key("k", { metaKey: true }), note, list, overrides, true), "place");
  assert.equal(partKeyTurn(key("s", { metaKey: true }), note, list, overrides, true), null);
});

class FakeElement {
  constructor(readonly parentElement: FakeElement | null = null) {}
}
const asElement = (element: FakeElement) => element as unknown as Element;

test("部品の場所は、押した所を囲むいちばん内側の登録から読み、外したら読まない", () => {
  vi.stubGlobal("Element", FakeElement);
  const outer = new FakeElement();
  const inner = new FakeElement(new FakeElement(outer));
  const target = new FakeElement(inner);
  const offOuter = registerKeyPlaces(asElement(outer), ["ノートの本文"]);
  assert.deepEqual(keyPlacesAt(key("k", { metaKey: true }, target)), ["ノートの本文"]);
  const offInner = registerKeyPlaces(asElement(inner), ["SQL の入力欄"]);
  assert.deepEqual(keyPlacesAt(key("k", { metaKey: true }, target)), ["SQL の入力欄"]);
  offInner();
  offOuter();
  assert.equal(keyPlacesAt(key("k", { metaKey: true }, target)), null);
  assert.equal(keyPlacesAt(key("k", { metaKey: true })), null);
});

test("only を付けた部品は、合うキーだけを振り分ける（ほかのキーは、外側の部品にも回さない）", () => {
  vi.stubGlobal("Element", FakeElement);
  const outer = new FakeElement();
  const terminal = new FakeElement(outer);
  const target = new FakeElement(terminal);
  const offOuter = registerKeyPlaces(asElement(outer), ["ノートの本文"]);
  const off = registerKeyPlaces(asElement(terminal), ["ターミナル"], (e) => e.ctrlKey && e.key === "Tab");
  assert.deepEqual(keyPlacesAt(key("Tab", { ctrlKey: true }, target)), ["ターミナル"]);
  assert.equal(keyPlacesAt(key("k", { metaKey: true }, target)), null);
  off();
  offOuter();
});
