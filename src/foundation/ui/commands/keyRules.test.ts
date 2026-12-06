import assert from "node:assert/strict";
import { test } from "vitest";
import { digitKeys, EVERYWHERE, fixedKey, localKey, whereOf, type Command, type KeyEntry } from "./index";
import { canLeaveKeys, isShellSpareKey, judgeKeys, shadowNotesOf, type KeyVerdict } from "./keyRules";

const command = (id: string, title: string, keys?: string | string[], extra: Partial<Command> = {}): Command => ({ id, title, keys, run: () => {}, ...extra });

const palette = command("palette.open", "検索・移動", "mod+k");
const sidebar = command("sidebar.toggle", "サイドバーの開閉", "mod+b");
const terminal = command("terminal.toggle", "ターミナルの開閉", ["ctrl+code:Backquote", "mod+j"], { capture: true });
const projectN = command("sidebar.projectN", "n 番目のプロジェクト", digitKeys("ctrl"), { digits: true });
const newChat = command("chat.new", "新しいチャット", "mod+n");
const newTab = command("chatPanel.newTab", "新しいタブ", "mod+t", { windows: "popout" });
const send = localKey({ id: "composer.send", title: "送る", keys: "Enter", where: "チャット欄" });
const sendNow = localKey({ id: "composer.sendNow", title: "作業中なら「いま」で送る", keys: "mod+Enter", where: "チャット欄" });
const run = localKey({ id: "database.run", title: "流す", keys: "mod+Enter", where: "SQL の入力欄" });
const wrap = localKey({ id: "files.toggleWrap", title: "折り返す", keys: "alt+code:KeyZ", where: "エディタ" });
const copyCell = localKey({ id: "database.copyCell", title: "セルの値をコピー", keys: "mod+c", where: "結果の表", typing: false });
const treeNext = localKey({ id: "tree.next", title: "次の行へ", keys: "ArrowDown", where: "木", typing: false });
const menuNext = localKey({ id: "menu.next", title: "次の項目へ", keys: "ArrowDown", where: "メニュー" });
const menuClose = localKey({ id: "menu.close", title: "メニューを閉じる", keys: "Escape", where: "メニュー", required: true });
const newline = fixedKey({ id: "composer.newline", title: "改行", keys: "shift+Enter", where: "チャット欄" });
const copy = fixedKey({ id: "app.copy", title: "コピー", keys: "mod+c", where: EVERYWHERE, owner: "アプリのメニュー" });
const zoomIn = fixedKey({ id: "app.zoomIn", title: "拡大", keys: "mod+=", where: EVERYWHERE, owner: "アプリのメニュー" });
const quit = fixedKey({ id: "app.quit", title: "Kickoff を終了", keys: "mod+q", where: EVERYWHERE, owner: "アプリのメニュー", reserved: true });
const spotlight = fixedKey({ id: "mac.spotlight", title: "Spotlight で探す", keys: "mod+ ", where: "Mac 全体", owner: "Mac", reserved: true });
const screenshot = fixedKey({ id: "mac.screenshot", title: "画面を撮る", keys: ["shift+mod+code:Digit3", "shift+mod+code:Digit4"], where: "Mac 全体", owner: "Mac", reserved: true });

const entries: KeyEntry[] = [palette, sidebar, terminal, projectN, newChat, newTab, send, sendNow, run, wrap, copyCell, treeNext, menuNext, menuClose, newline, copy, zoomIn, quit, spotlight, screenshot];
const judge = (entry: Command | ReturnType<typeof localKey>, keys: string[], overrides = {}): KeyVerdict => judgeKeys(entry, keys, entries, overrides, true);
const reasonOf = (verdict: KeyVerdict) => (verdict.kind === "refuse" ? verdict.reason : null);
const notesOf = (verdict: KeyVerdict) => (verdict.kind === "refuse" ? null : verdict.notes);

test("judgeKeys: Mac・アプリのメニューが取るキー（reserved）は、どの項目にも付けない（1〜9 は 9 つのどれかが当たれば）", () => {
  assert.equal(reasonOf(judge(sidebar, ["mod+q"])), "⌘Q はアプリのメニューの「Kickoff を終了」で使うので、付けられません");
  assert.equal(reasonOf(judge(treeNext, ["mod+ "])), "⌘Space は Mac の「Spotlight で探す」で使うので、付けられません");
  assert.equal(reasonOf(judge(projectN, digitKeys("shift+mod"))), "⇧⌘3 は Mac の「画面を撮る」で使うので、付けられません");
});

test("judgeKeys: どこでも効く操作には、⌘・⌃・⌥ のないキー（F1〜F24 は除く）・文字・入力欄の編集・日本語入力のキーを付けない", () => {
  for (const combo of ["Enter", "Escape", "shift+Tab", "j", "shift+j", "ArrowDown", "Backspace"]) assert.match(String(reasonOf(judge(sidebar, [combo]))), /どこでも効く操作には付けられません/, combo);
  assert.match(String(reasonOf(judge(sidebar, ["alt+code:KeyB"]))), /^⌥B は文字の入力になる/);
  assert.match(String(reasonOf(judge(sidebar, ["ctrl+a"]))), /^⌃A は入力欄の文字の編集に使う/);
  assert.match(String(reasonOf(judge(sidebar, ["mod+ArrowLeft"]))), /入力欄の文字の編集/);
  assert.match(String(reasonOf(judge(sidebar, ["ctrl+j"]))), /^⌃J は日本語入力に使う/);
  assert.equal(judge(sidebar, ["F5"]).kind, "ok");
  assert.equal(judge(sidebar, ["ctrl+alt+code:KeyB"]).kind, "ok");
});

test("judgeKeys: 文字を打つ所のキーは文字・入力欄の編集を断り、文字を打たない場所（typing: false）には付けられる。項目の既定のキーは断らない", () => {
  assert.match(String(reasonOf(judge(sendNow, ["j"]))), /文字を打つ所で効く操作には付けられません/);
  assert.match(String(reasonOf(judge(send, ["mod+v"]))), /入力欄の文字の編集/);
  // ⌥ つきは押したキーを位置（code:）で書く（⌥⇧⌘V で押したもの）
  assert.match(String(reasonOf(judge(send, ["alt+shift+mod+code:KeyV"]))), /入力欄の文字の編集/);
  assert.deepEqual(judge(treeNext, ["j"]), { kind: "ok", notes: [] });
  assert.deepEqual(judge(treeNext, ["ctrl+a"]), { kind: "ok", notes: [] });
  // Enter・矢印などは、文字を打つ所のその場所だけのキーに付けられる
  assert.deepEqual(judge(run, ["Enter"]), { kind: "ok", notes: [] });
  // 既定の ⌥Z は断らない（ほかの ⌥ と文字は断る）
  assert.equal(judge(wrap, ["alt+code:KeyZ"]).kind, "ok");
  assert.match(String(reasonOf(judge(wrap, ["alt+code:KeyX"]))), /文字の入力になる/);
});

test("judgeKeys: 同じ場所（どちらも「どこでも」も）のほかの項目が使うキーは、付け替えるか聞く。効くウィンドウ・場所が分かれるならそのまま", () => {
  assert.deepEqual(judge(palette, ["mod+b"]), { kind: "clash", clashes: [{ entry: sidebar, keys: ["mod+b"], message: "⌘B は「サイドバーの開閉」で使っています" }], notes: [] });
  assert.deepEqual(judge(send, ["mod+Enter"]), { kind: "clash", clashes: [{ entry: sendNow, keys: ["mod+Enter"], message: "⌘Enter は「作業中なら「いま」で送る」で使っています" }], notes: [] });
  // 本体だけの操作と別ウィンドウだけの操作は同時に動かない（別ウィンドウから本体に頼む操作は、別ウィンドウでも動くのでぶつかる）
  assert.deepEqual(judge(newChat, ["mod+t"]), { kind: "ok", notes: [] });
  assert.equal(judge({ ...newChat, fromPopout: "main" }, ["mod+t"]).kind, "clash");
  // 変えたキーで見る（外したキーはぶつからない）
  assert.deepEqual(judge(palette, ["mod+b"], { "sidebar.toggle": [] }), { kind: "ok", notes: [] });
});

test("judgeKeys: 変えられないキーと同じ場所でぶつかるなら断る。最後の閉じる・やめる・決めるのキーは外させない", () => {
  assert.equal(reasonOf(judge(send, ["shift+Enter"])), "⇧Enter は「改行」で使っていて、変えられません");
  assert.equal(reasonOf(judge(sidebar, ["mod+="])), "⌘= はアプリのメニューの「拡大」で使っていて、変えられません");
  assert.equal(reasonOf(judge(menuNext, ["Escape"])), "Esc は「メニューを閉じる」の最後のキーなので、外せません（閉じる・やめる・決めるのキーは 1 つ残します）");
  assert.equal(judge(menuNext, ["Escape"], { "menu.close": ["Escape", "mod+."] }).kind, "clash");
  assert.equal(canLeaveKeys(menuClose, []), false);
  assert.equal(canLeaveKeys(menuClose, ["mod+."]), true);
  assert.equal(canLeaveKeys(menuNext, []), true);
});

test("judgeKeys: 「どこでも」とその場所だけは、その場所のキーが先に動くと知らせる（ほかより先に受ける操作とは付け替えるか聞く）", () => {
  assert.deepEqual(notesOf(judge(palette, ["mod+Enter"])), ["⌘Enter は、チャット欄・SQL の入力欄では、その場所の「作業中なら「いま」で送る」などが先に動きます"]);
  assert.deepEqual(notesOf(judge(treeNext, ["mod+="])), ["木では、アプリのメニューの「拡大」の代わりにこちらが動きます"]);
  // どちらも既定のキーどうし（Kickoff が決めた重なり）は知らせない
  assert.deepEqual(judge(copyCell, ["mod+c"]), { kind: "ok", notes: [] });
  const verdict = judge(treeNext, ["mod+j"]);
  assert.equal(verdict.kind, "clash");
  assert.deepEqual(verdict.kind === "clash" && verdict.clashes.map((c) => [c.entry.id, c.message]), [["terminal.toggle", "⌘J は「ターミナルの開閉」（どこでも、その場所のキーより先に受ける操作）で使っています"]]);
});

test("judgeKeys: 1〜9 の項目は修飾キーの組の 9 つをまとめて外す。届かないことがあるキーを知らせる", () => {
  const verdict = judge(sidebar, ["ctrl+code:Digit3"]);
  assert.equal(verdict.kind, "clash");
  assert.deepEqual(verdict.kind === "clash" && verdict.clashes.map((c) => [c.keys, c.message]), [[digitKeys("ctrl"), "⌃3 は「n 番目のプロジェクト」で使っています。付け替えると ⌃1〜⌃9 をまとめて外します"]]);
  // ⌃1〜⌃9 はターミナルの中でも Kickoff が先に受けるので、ターミナルの知らせは出さない
  assert.deepEqual(notesOf(verdict), ["⌃3 は、Mac の設定で「デスクトップ 3 へ切り替え」をオンにしていると届きません"]);
  assert.deepEqual(notesOf(judge(projectN, digitKeys("ctrl"), { "sidebar.projectN": digitKeys("alt+mod") })), []);
  assert.deepEqual(notesOf(judge(projectN, digitKeys("alt+ctrl"))), ["⌘ のないキーは、ターミナルの中ではターミナルに送るので効きません"]);
  assert.deepEqual(notesOf(judge(palette, ["shift+mod+a"])), ["⇧⌘A は Mac のサービスにも使われていて、この操作が動かない所で文を選んで押すと、サービスが動きます"]);
  assert.deepEqual(notesOf(judge(palette, ["alt+mod+code:KeyK"])), ["⌥⌘K はキーの位置で覚えます（キー配列を変えると、同じ位置にある別のキーで動きます）"]);
  // ほかより先に受ける操作は、ターミナルの中でも効く
  assert.deepEqual(notesOf(judge(terminal, ["ctrl+alt+code:KeyT"])), ["⌃⌥T はキーの位置で覚えます（キー配列を変えると、同じ位置にある別のキーで動きます）"]);
});

test("judgeKeys: 押したキーの書き方（⌃3 は \"ctrl+3\"・⌃` は \"ctrl+`\"）が宣言の書き方と違っても、同じ押し方ならぶつかり・決まりを見る", () => {
  const clashOf = (verdict: KeyVerdict) => (verdict.kind === "clash" ? verdict.clashes.map((c) => c.entry.id) : verdict.kind);
  assert.deepEqual(clashOf(judge(sidebar, ["ctrl+3"])), ["sidebar.projectN"]);
  assert.deepEqual(clashOf(judge(sidebar, ["ctrl+`"])), ["terminal.toggle"]);
  // ⌃3 はターミナルの中でも Kickoff が先に受けるので、ターミナルの知らせは出さない
  assert.deepEqual(notesOf(judge(sidebar, ["ctrl+3"])), ["⌃3 は、Mac の設定で「デスクトップ 3 へ切り替え」をオンにしていると届きません"]);
  // ⇧ で出る記号（読み込んだファイルの書き方）は、⇧ と元のキーと同じ
  assert.match(String(reasonOf(judge(sidebar, ["mod+#"]))), /Mac の「画面を撮る」で使うので、付けられません$/);
  assert.deepEqual(clashOf(judge(palette, ["mod+>"], { "sidebar.toggle": ["shift+mod+code:Period"] })), ["sidebar.toggle"]);
  assert.deepEqual(clashOf(judge(palette, ["alt+mod+t"], { "sidebar.toggle": ["alt+mod+code:KeyT"] })), ["sidebar.toggle"]);
  assert.match(String(reasonOf(judge(send, ["ctrl+code:KeyA"]))), /入力欄の文字の編集/);
  // 押し方が違えばぶつからない
  assert.equal(judge(palette, ["mod+."], { "sidebar.toggle": ["shift+mod+code:Period"] }).kind, "ok");
});

test("judgeKeys: シェルがほとんど使わない ⌃ のキー（⌃Tab・⌃⇧Tab・⌃1〜⌃9）は、ターミナルの中でも効くので知らせない", () => {
  assert.deepEqual(notesOf(judge(palette, ["ctrl+Tab"])), []);
  assert.deepEqual(notesOf(judge(palette, ["ctrl+shift+Tab"])), []);
  assert.deepEqual(notesOf(judge(palette, ["ctrl+g"])), ["⌘ のないキーは、ターミナルの中ではターミナルに送るので効きません"]);
  assert.deepEqual(notesOf(judge(palette, ["alt+Tab"])), ["⌘ のないキーは、ターミナルの中ではターミナルに送るので効きません"]);
});

test("isShellSpareKey: ⌃Tab・⌃⇧Tab・⌃1〜⌃9（数字はキーの位置）だけ", () => {
  const press = (key: string, code: string, mods: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }) => ({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
  assert.equal(isShellSpareKey(press("Tab", "Tab", { ctrlKey: true }), true), true);
  assert.equal(isShellSpareKey(press("Tab", "Tab", { ctrlKey: true, shiftKey: true }), true), true);
  assert.equal(isShellSpareKey(press("1", "Digit1", { ctrlKey: true }), true), true);
  assert.equal(isShellSpareKey(press("9", "Digit9", { ctrlKey: true }), true), true);
  assert.equal(isShellSpareKey(press("0", "Digit0", { ctrlKey: true }), true), false);
  assert.equal(isShellSpareKey(press("e", "KeyE", { ctrlKey: true }), true), false);
  assert.equal(isShellSpareKey(press("Tab", "Tab", {}), true), false);
  assert.equal(isShellSpareKey(press("Tab", "Tab", { metaKey: true }), true), false);
  assert.equal(isShellSpareKey(press("¡", "Digit1", { ctrlKey: true, altKey: true }), true), false);
});

test("judgeKeys: 2 か所で効くキーは、どちらの場所の項目ともぶつかり、ほかの場所とは分かれる", () => {
  const toggle = localKey({ id: "chat.readToggle", title: "既読と未読を切り替える", keys: "mod+shift+u", where: ["チャット欄", "木"] });
  const withToggle: KeyEntry[] = [...entries, toggle];
  const clashOf = (verdict: KeyVerdict) => (verdict.kind === "clash" ? verdict.clashes.map((c) => c.entry.id) : verdict.kind);
  assert.deepEqual(clashOf(judgeKeys(toggle, ["Enter"], withToggle, {}, true)), ["composer.send"]);
  assert.deepEqual(clashOf(judgeKeys(treeNext, ["mod+shift+u"], withToggle, {}, true)), ["chat.readToggle"]);
  assert.equal(judgeKeys(menuNext, ["mod+shift+u"], withToggle, {}, true).kind, "ok");
});

test("judgeKeys・whereOf: 呼び名（whereLabel）のある項目も、ぶつかりは効く場所の並びで見て、バッジと知らせは呼び名で出す", () => {
  const save = localKey({ id: "document.save", title: "保存", keys: "mod+s", where: ["ノートの本文", "結果の表"], whereLabel: "ノート・表" });
  const withSave: KeyEntry[] = [...entries, save];
  const clashOf = (verdict: KeyVerdict) => (verdict.kind === "clash" ? verdict.clashes.map((c) => c.entry.id) : verdict.kind);
  assert.equal(whereOf(save), "ノート・表");
  assert.deepEqual(clashOf(judgeKeys(copyCell, ["mod+s"], withSave, {}, true)), ["document.save"]);
  assert.equal(judgeKeys(run, ["mod+s"], withSave, {}, true).kind, "ok");
  assert.deepEqual(notesOf(judgeKeys(sidebar, ["mod+s"], withSave, {}, true)), ["⌘S は、ノート・表では、その場所の「保存」が先に動きます"]);
});

test("shadowNotesOf: どこでも効く操作のキーが、エディタだけが受けるキーと同じなら、行にいつも出す知らせ（付けたときの知らせには出さない）", () => {
  const editors = ["ファイルのエディタ", "ノートの本文", "SQL の入力欄"];
  const outdent = fixedKey({ id: "editor.outdent", title: "字下げを戻す", keys: "mod+[", where: editors, shadowsEverywhere: true });
  const back = command("navigation.back", "前の画面", "mod+[");
  const all = [...entries, outdent, back];
  assert.deepEqual(shadowNotesOf(back, all, {}, true), ["⌘[ は、ファイルのエディタ・ノートの本文・SQL の入力欄では「字下げを戻す」になります"]);
  assert.deepEqual(shadowNotesOf(back, all, { "navigation.back": ["mod+y"] }, true), []);
  assert.deepEqual(shadowNotesOf(sidebar, all, { "sidebar.toggle": ["mod+["] }, true), ["⌘[ は、ファイルのエディタ・ノートの本文・SQL の入力欄では「字下げを戻す」になります"]);
  // その場所だけのキーには出さない。付けたときの知らせは、行にいつも出すので重ねない
  assert.deepEqual(shadowNotesOf(outdent, all, {}, true), []);
  assert.deepEqual(notesOf(judgeKeys(sidebar, ["mod+["], all, {}, true)), []);
});
