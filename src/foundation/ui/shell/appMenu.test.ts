import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { fixedKey, localKey, type Command } from "@/foundation/ui/commands";
import { appMenuPassKeys, appMenuSpecs, focusedForeignFrame, receivePassedKey, type AppMenuItem } from "./appMenu";

const close: Command = { id: "t.close", title: "タブを閉じる", keys: "mod+w", run: () => {} };
const hardReload = localKey({ id: "t.hard", title: "キャッシュを使わずに読み込み直す", keys: "shift+mod+r", where: "ブラウザのタブ" });
const items: AppMenuItem[] = [
  { id: "t.close", place: "file", order: 10 },
  { id: "t.hard", place: "view", order: 20 },
  // キーの登録の一覧にない項目は渡さない
  { id: "t.none", place: "view", order: 30 },
];

test("appMenuSpecs: キーの登録の一覧の名前と、いまのキーをメニューの書き方で渡す", () => {
  assert.deepEqual(appMenuSpecs(items, [close, hardReload], {}), [
    { id: "t.close", place: "file", label: "タブを閉じる", accelerators: ["Command+W"] },
    { id: "t.hard", place: "view", label: "キャッシュを使わずに読み込み直す", accelerators: ["Shift+Command+R"] },
  ]);
});

test("appMenuSpecs: 変えたキーを読み、全部外したらキーなし。メニューで受けられないキーは省く", () => {
  const specs = appMenuSpecs(items, [close, hardReload], { "t.close": ["mod+w", "ctrl+w", "Escape"], "t.hard": [] });
  assert.deepEqual(
    specs.map((s) => s.accelerators),
    [["Command+W", "Control+W"], []],
  );
});

test("appMenuSpecs: 入れ子の文書より先に受ける項目（first）は印を付けて渡す", () => {
  const specs = appMenuSpecs([{ id: "t.close", place: "file", order: 10, first: true }], [close], {});
  assert.deepEqual(specs, [{ id: "t.close", place: "file", label: "タブを閉じる", accelerators: ["Command+W"], first: true }]);
});

test("appMenuPassKeys: どこでも効くキーとその場所のキーの、いまのキーのうちメニューで受けられるもの。項目とアプリのメニューのキー・同じキーは 1 つ", () => {
  const palette: Command = { id: "t.palette", title: "検索・移動", keys: ["mod+k", "mod+w"], run: () => {} };
  const projects: Command = { id: "t.projects", title: "n 番目のプロジェクト", keys: ["ctrl+code:Digit1", "ctrl+1"], run: () => {} };
  const urlField = localKey({ id: "t.url", title: "URL の欄へ", keys: ["mod+l", "Escape"], where: "ブラウザのタブ" });
  // 変えられないキー（エディタ・Mac のもの）は戻さない
  const editorKey = fixedKey({ id: "t.indent", title: "字下げ", keys: "mod+]", where: "エディタ" });
  // アプリのメニューの決まった項目のキー（⌘C）は、その項目が受ける
  const copyHere = localKey({ id: "t.copy", title: "行をコピー", keys: "mod+c", where: "DB の表" });
  const specs = appMenuSpecs(items, [close, hardReload], {});
  const keys = appMenuPassKeys(specs, [close, palette, projects, urlField, editorKey, copyHere], { "t.palette": ["mod+k", "mod+w", "shift+mod+p"] });
  assert.deepEqual(keys, [
    { combo: "mod+k", accelerator: "Command+K" },
    { combo: "shift+mod+p", accelerator: "Shift+Command+P" },
    { combo: "ctrl+code:Digit1", accelerator: "Control+1" },
    { combo: "mod+l", accelerator: "Command+L" },
    { combo: "Escape", accelerator: "Escape" },
  ]);
});

test("appMenuPassKeys: Fn の印のキー（F キー・矢印・Home・End・PageUp・PageDown・前方削除）は戻さない（メニューが画面より先に受けてしまうため）", () => {
  const moves: Command = { id: "t.moves", title: "前のプロジェクト", keys: ["mod+alt+ArrowUp", "mod+ArrowDown", "ctrl+Home", "mod+PageDown", "alt+mod+Delete", "mod+k"], run: () => {} };
  const editCell = localKey({ id: "t.cell", title: "セルを書き直す", keys: ["Enter", "F2", "ctrl+F12"], where: "結果の表" });
  assert.deepEqual(appMenuPassKeys([], [moves, editCell], {}), [
    { combo: "mod+k", accelerator: "Command+K" },
    { combo: "Escape", accelerator: "Escape" },
  ]);
});

/** 偽の文書（ピントのある要素と、iframe の中の文書だけ） */
interface FakeElement {
  tagName: string;
  forwards?: boolean;
  contentDocument?: { activeElement: FakeElement | null } | null;
  dispatchEvent?: (e: Event) => boolean;
}
const el = (tagName: string, more: Omit<FakeElement, "tagName"> = {}) => ({ tagName, hasAttribute: (name: string) => name === "data-forwards-keys" && Boolean(more.forwards), ...more });
const docOf = (activeElement: FakeElement | null) => ({ activeElement }) as unknown as Document;

test("focusedForeignFrame: ピントが入れ子の文書（webview・iframe・PDF）にあるとき、外の文書の要素を返す。自分でキーを渡し直す枠は除く", () => {
  const webview = el("WEBVIEW");
  const crossOrigin = el("IFRAME", { contentDocument: null });
  // PDF の枠は中を読めても、キーを渡し直さない
  const pdf = el("IFRAME", { contentDocument: { activeElement: el("BODY") } });
  assert.equal(focusedForeignFrame(docOf(webview)), webview);
  assert.equal(focusedForeignFrame(docOf(crossOrigin)), crossOrigin);
  assert.equal(focusedForeignFrame(docOf(pdf)), pdf);
  // 自分で渡し直す枠（HtmlFrame）から戻ってきたのは、画面が使わなかったキー。その中のさらに入れ子の文書なら、その枠で押したキー
  const htmlPage = el("IFRAME", { forwards: true, contentDocument: { activeElement: el("BODY") } });
  const nested = el("IFRAME", { forwards: true, contentDocument: { activeElement: el("IFRAME", { contentDocument: null }) } });
  assert.equal(focusedForeignFrame(docOf(htmlPage)), null);
  assert.equal(focusedForeignFrame(docOf(nested)), nested);
  assert.equal(focusedForeignFrame(docOf(el("BODY"))), null);
  assert.equal(focusedForeignFrame(docOf(null)), null);
});

test("receivePassedKey: 戻ってきたキーを、ピントのある入れ子の文書の要素で押したキーとして渡す。ピントが外の文書なら渡さない", () => {
  vi.stubGlobal(
    "KeyboardEvent",
    class extends Event {
      readonly init: KeyboardEventInit;
      constructor(type: string, init: KeyboardEventInit) {
        super(type, init);
        this.init = init;
      }
    },
  );
  const got: KeyboardEventInit[] = [];
  const webview = el("WEBVIEW", { dispatchEvent: (e) => (got.push((e as Event & { init: KeyboardEventInit }).init), true) });
  receivePassedKey("alt+mod+code:KeyI", docOf(webview));
  receivePassedKey("mod+k", docOf(el("BODY", { dispatchEvent: () => assert.fail("外の文書には渡さない") })));
  assert.equal(got.length, 1);
  assert.deepEqual(
    { key: got[0].key, code: got[0].code, meta: got[0].metaKey, alt: got[0].altKey, ctrl: got[0].ctrlKey, shift: got[0].shiftKey, bubbles: got[0].bubbles, cancelable: got[0].cancelable },
    { key: "i", code: "KeyI", meta: true, alt: true, ctrl: false, shift: false, bubbles: true, cancelable: true },
  );
});

test("receivePassedKey: 入れ子の文書が使わなかった Esc は、その文書を囲む開いたダイアログに閉じる頼みを出す（キーの知らせは渡さない）", () => {
  const closed: string[] = [];
  const dialog = { requestClose: () => closed.push("dialog") };
  const inDialog = el("IFRAME", { contentDocument: null, dispatchEvent: () => assert.fail("Esc はキーとして渡さない") });
  receivePassedKey("Escape", docOf(Object.assign(inDialog, { closest: (selector: string) => (selector === "dialog[open]" ? dialog : null) })));
  assert.deepEqual(closed, ["dialog"]);
  // ダイアログの外の文書・外の文書にピントがあるときは何もしない
  receivePassedKey("Escape", docOf(Object.assign(el("WEBVIEW", { dispatchEvent: () => assert.fail("渡さない") }), { closest: () => null })));
  receivePassedKey("Escape", docOf(el("BODY")));
  assert.deepEqual(closed, ["dialog"]);
});

test("appMenuPassKeys: 2 つ続けるキーは 1 つ目を戻す（ページが使わなければ画面が 2 つ目を待ち始める）。同じ 1 つ目は 1 つ・修飾キー 2 回は戻さない", () => {
  const save: Command = { id: "t.save", title: "保存", keys: ["mod+k mod+s", "mod+k s"], run: () => {} };
  const search: Command = { id: "t.search", title: "探す", keys: "shift shift", run: () => {} };
  assert.deepEqual(appMenuPassKeys([], [save, search], {}), [
    { combo: "mod+k", accelerator: "Command+K" },
    { combo: "Escape", accelerator: "Escape" },
  ]);
});

test("appMenuSpecs: 2 回押すキーはメニューに出せないので、項目は残してキーを空ける（1 回押しもあれば、それを出す）", () => {
  const save: Command = { id: "t.save", title: "保存", keys: "mod+s", run: () => {} };
  const saveItems: AppMenuItem[] = [{ id: "t.save", place: "file", order: 10 }];
  assert.deepEqual(appMenuSpecs(saveItems, [save], { "t.save": ["mod+k mod+s"] }), [{ id: "t.save", place: "file", label: "保存", accelerators: [] }]);
  assert.deepEqual(
    appMenuSpecs(saveItems, [save], { "t.save": ["shift shift", "mod+s"] }).map((spec) => spec.accelerators),
    [["Command+S"]],
  );
});
