import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { FakeElement, FakeInput, keyInput, stubTextFields, targetOf } from "@/foundation/ui/testing/keyInput";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { currentKeysOf, readKeyOverrides, resetAllKeys, setEntryKeys, setKeysOf, subscribeKeyOverrides } from "./commands";
import { runCommandKey } from "./runCommands";
import { digitGroupsOf, digitOf } from "./keyCombo";
import {
  commandHandler,
  commands,
  digitKeys,
  fixedKey,
  holdsKeyOf,
  keyChipsOf,
  KeyHint,
  keyHints,
  keyItems,
  keyLabel,
  keyLabelsOf,
  localKey,
  matchDigitOf,
  matchKey,
  matchKeyOf,
  paletteCommands,
  runCommand,
  useCommandKeys,
  withKey,
  type Command,
  type CommandContext,
} from "./index";

installMemoryStorage();

const main: CommandContext = { window: "main", route: null, projectId: null };

test("matchKey: mod は Mac で ⌘ だけ（⌃ は入力欄の編集に残す）、ほかで Ctrl だけ", () => {
  const rows: [KeyInput, string, boolean, boolean][] = [
    [keyInput("k", { metaKey: true }), "mod+k", true, true],
    [keyInput("k", { ctrlKey: true }), "mod+k", true, false],
    [keyInput("k", { ctrlKey: true }), "mod+k", false, true],
    [keyInput("k", { metaKey: true }), "mod+k", false, false],
    [keyInput("k", { metaKey: true, ctrlKey: true }), "mod+k", true, false],
    // Control をそのまま書いたキーはどこでも Control
    [keyInput("`", { ctrlKey: true }), "ctrl+`", true, true],
    [keyInput("`", { ctrlKey: true }), "ctrl+`", false, true],
    [keyInput("1", { ctrlKey: true, metaKey: true }), "ctrl+1", true, false],
    // ⌘ と ⌃ を両方書いたキー（⌃⌘F）は、Mac では両方を押したときだけ。ほかでは Ctrl
    [keyInput("f", { metaKey: true, ctrlKey: true }), "mod+ctrl+f", true, true],
    [keyInput("f", { metaKey: true }), "mod+ctrl+f", true, false],
    [keyInput("f", { ctrlKey: true }), "mod+ctrl+f", true, false],
    [keyInput("f", { ctrlKey: true }), "mod+ctrl+f", false, true],
    // 修飾キーなしのキーは、⌘・⌃ を押していたら合わない
    [keyInput("Escape"), "Escape", true, true],
    [keyInput("Escape", { metaKey: true }), "Escape", true, false],
  ];
  for (const [e, combo, mac, expected] of rows) assert.equal(matchKey(e, combo, mac), expected, `${combo} mac=${mac} ${JSON.stringify(e)}`);
});

test("matchKey: Shift つき・⌥ つきは書いたものだけ。⌥ つきはキーの位置（code:）で見る。1 文字は大文字・小文字を区別しない", () => {
  assert.equal(matchKey(keyInput("k", { metaKey: true, shiftKey: true }), "mod+k", true), false);
  assert.equal(matchKey(keyInput("A", { metaKey: true, shiftKey: true }), "mod+shift+a", true), true);
  assert.equal(matchKey(keyInput("a", { metaKey: true }), "mod+shift+a", true), false);
  assert.equal(matchKey(keyInput("b", { metaKey: true, altKey: true }), "mod+b", true), false);
  // ⌥ を押すと文字が変わる（⌥⌘T の key は "†"）
  assert.equal(matchKey(keyInput("†", { code: "KeyT", metaKey: true, altKey: true }), "mod+alt+code:KeyT", true), true);
  assert.equal(matchKey(keyInput("t", { code: "KeyT", metaKey: true }), "mod+alt+code:KeyT", true), false);
  // Shift を押すと「.」が「>」になる（⌘⇧. もキーの位置で見る）
  assert.equal(matchKey(keyInput(">", { code: "Period", metaKey: true, shiftKey: true }), "mod+shift+code:Period", true), true);
  assert.equal(matchKey(keyInput("[", { metaKey: true }), "mod+[", true), true);
  assert.equal(matchKey(keyInput("+", { metaKey: true }), "mod++", true), true);
  // 記号は ⇧ を問わない（US の ⌘⇧= も JIS の ⌘⇧; も "+" が出る）。英字・数字・Space は ⇧ をちょうど比べる
  assert.equal(matchKey(keyInput("+", { metaKey: true, shiftKey: true }), "mod++", true), true);
  assert.equal(matchKey(keyInput("=", { metaKey: true, shiftKey: true }), "mod+=", true), true);
  assert.equal(matchKey(keyInput("+", { metaKey: true }), "mod+shift++", true), false);
  assert.equal(matchKey(keyInput(" ", { metaKey: true, shiftKey: true }), "mod+ ", true), false);
  assert.equal(matchKey(keyInput("1", { ctrlKey: true, shiftKey: true }), "ctrl+1", true), false);
  assert.equal(matchKey(keyInput("ArrowRight", { metaKey: true, altKey: true }), "mod+alt+ArrowRight", true), true);
});

test("keyLabel: 修飾キーは書いた順によらず、Mac はメニューと同じ ⌃⌥⇧⌘ の順に記号で続け、ほかは + でつなぐ", () => {
  assert.equal(keyLabel("mod+shift+s", true), "⇧⌘S");
  assert.equal(keyLabel("shift+mod+s", true), "⇧⌘S");
  assert.equal(keyLabel("mod+shift+s", false), "Ctrl+Shift+S");
  assert.equal(keyLabel("mod+ctrl+alt+shift+k", true), "⌃⌥⇧⌘K");
  assert.equal(keyLabel("alt+mod+code:KeyT", true), "⌥⌘T");
  assert.equal(keyLabel("ctrl+`", true), "⌃`");
  assert.equal(keyLabel("mod+[", false), "Ctrl+[");
  assert.equal(keyLabel("ctrl+code:Digit1", true), "⌃1");
  assert.equal(keyLabel("Escape", true), "Esc");
  assert.equal(keyLabel("mod+shift+code:Period", true), "⇧⌘.");
  assert.equal(keyLabel("mod+alt+ArrowUp", true), "⌥⌘↑");
  assert.equal(keyLabel("mod+code:Backslash", true), "⌘\\");
  assert.equal(keyLabel("ctrl+code:Backquote", true), "⌃`");
});

/** 走らせた id を並べるコマンド */
function recorder() {
  const ran: string[] = [];
  const make = (id: string, keys: string, extra: Partial<Command> = {}): Command => ({ id, title: id, keys, run: () => void ran.push(id), ...extra });
  return { ran, make };
}

test("runCommandKey: 先に受けたキー（defaultPrevented）は evenIfHandled の項目だけ。when が通らなければキーを奪わない", () => {
  const { ran, make } = recorder();
  const list = [make("find", "mod+f"), make("save", "mod+shift+s", { evenIfHandled: true }), make("back", "mod+[", { when: () => false })];
  assert.equal(runCommandKey(keyInput("f", { metaKey: true, defaultPrevented: true }), main, "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("s", { metaKey: true, shiftKey: true, defaultPrevented: true }), main, "bubble", list, true), true);
  // ⌘[ ⌘] はエディタ・ダイアログの中では奪わない（when で断る）
  assert.equal(runCommandKey(keyInput("[", { metaKey: true }), main, "bubble", list, true), false);
  assert.deepEqual(ran, ["save"]);
});

test("runCommandKey: capture の項目は capture の段階だけで受け（ターミナルの中でも効く）、ほかはふだんの段階", () => {
  const { ran, make } = recorder();
  const list = [make("bottom", "ctrl+`", { capture: true }), make("palette", "mod+k")];
  assert.equal(runCommandKey(keyInput("`", { ctrlKey: true }), main, "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("`", { ctrlKey: true }), main, "capture", list, true), true);
  assert.equal(runCommandKey(keyInput("k", { metaKey: true }), main, "capture", list, true), false);
  assert.equal(runCommandKey(keyInput("k", { metaKey: true }), main, "bubble", list, true), true);
  assert.deepEqual(ran, ["bottom", "palette"]);
});

test("runCommandKey: 効くウィンドウ（既定はメイン）と、run が false ならキーを奪わず次の項目へ", () => {
  const { ran, make } = recorder();
  const popout: CommandContext = { window: "popout", route: null, projectId: null };
  const list = [make("focus", "mod+l", { run: () => (ran.push("focus"), false) }), make("mainOnly", "mod+n"), make("both", "mod+n", { windows: "both" })];
  assert.equal(runCommandKey(keyInput("l", { metaKey: true }), main, "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("n", { metaKey: true }), popout, "bubble", list, true), true);
  assert.deepEqual(ran, ["focus", "both"]);
});

test("runCommand・useCommandKeys・KeyHint: 表のコマンドを id で走らせ、キーの表示を出す", () => {
  const { ran, make } = recorder();
  useTestContributions([commands.item(make("settings.open", "mod+,")), commands.item(make("none", "mod+x", { keys: undefined }))]);
  assert.equal(runCommand("settings.open", { window: "popout", route: null, projectId: null }), false);
  assert.equal(runCommand("settings.open", { window: "main", route: null, projectId: null }), true);
  assert.equal(runCommand("unknown", main), false);
  assert.deepEqual(ran, ["settings.open"]);
  let shown: (string | null)[] = [];
  const Probe = () => {
    shown = [useCommandKeys("settings.open"), useCommandKeys("none"), useCommandKeys("unknown")];
    return null;
  };
  renderToString(createElement(Probe));
  assert.equal(shown[0] === "⌘," || shown[0] === "Ctrl+,", true);
  assert.deepEqual(shown.slice(1), [null, null]);
  assert.match(renderToString(createElement(KeyHint, { command: "settings.open" })), /<kbd aria-hidden="true">(⌘,|Ctrl\+,)<\/kbd>/);
  assert.equal(renderToString(createElement(KeyHint, { command: "none" })), "");
});

test("localKey・matchKeyOf: その場所だけで効くキーは部品が判定する（変換中のキーは合わない）。殻の keydown・runCommand は走らせない", () => {
  const sendNow = localKey({ id: "x.sendNow", title: "いま送る", keys: ["mod+Enter", "ctrl+Enter"], where: "欄" });
  assert.equal(matchKeyOf(keyInput("Enter", { metaKey: true }), sendNow, true), true);
  assert.equal(matchKeyOf(keyInput("Enter", { ctrlKey: true }), sendNow, true), true);
  assert.equal(matchKeyOf(keyInput("Enter"), sendNow, true), false);
  assert.equal(matchKeyOf(keyInput("Enter", { metaKey: true, isComposing: true }), sendNow, true), false);
  assert.deepEqual(keyLabelsOf(sendNow, {}, true), ["⌘Enter", "⌃Enter"]);
  const menu = fixedKey({ id: "x.quit", title: "終了", keys: "mod+q", where: "欄" });
  const { ran, make } = recorder();
  const list = [sendNow, menu, make("palette", "mod+k", { group: "操作" })];
  // 殻の keydown は、その場所だけで効くキー・変えられないキーを走らせない（同じキーでも奪わない）
  assert.equal(runCommandKey(keyInput("Enter", { metaKey: true }), main, "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("q", { metaKey: true }), main, "bubble", list, true), false);
  useTestContributions(keyItems({ sendNow, menu }));
  assert.equal(runCommand("x.sendNow", main), false);
  assert.deepEqual(ran, []);
});

test("digitKeys・digitOf・digitGroupsOf: 1〜9 は数字のキーの位置で書き、修飾キーの組ごとの 9 つに分ける（1〜9 がそろっていなければ null）", () => {
  assert.deepEqual(digitKeys("ctrl").slice(0, 2), ["ctrl+code:Digit1", "ctrl+code:Digit2"]);
  assert.equal(digitKeys("").at(-1), "code:Digit9");
  assert.deepEqual(keyLabelsOf(localKey({ id: "x.n", title: "n 番目", keys: digitKeys("mod+alt"), where: "欄" }), {}, true).slice(0, 2), ["⌥⌘1", "⌥⌘2"]);
  assert.equal(digitOf("ctrl+code:Digit3"), 2);
  assert.equal(digitOf("ctrl+3"), -1);
  assert.equal(digitOf("code:Digit0"), -1);
  assert.deepEqual(digitGroupsOf([...digitKeys("ctrl"), ...digitKeys("mod+alt")]), [digitKeys("ctrl"), digitKeys("mod+alt")]);
  assert.deepEqual(digitGroupsOf([]), []);
  assert.equal(digitGroupsOf(digitKeys("ctrl").slice(0, 8)), null);
  assert.equal(digitGroupsOf([...digitKeys("ctrl").slice(0, 8), "alt+code:Digit9"]), null);
  assert.equal(digitGroupsOf(digitKeys("ctrl").reverse()), null);
});

test("matchDigitOf: 1〜9 をまとめて持つ項目は、数字のキーの位置で何番目か（⌥・⇧ で文字が変わっても。合わない・変換中は -1）", () => {
  const pick = localKey({ id: "x.pick", title: "n 番目を選ぶ", keys: digitKeys("mod+alt"), digits: true, where: "欄" });
  assert.equal(matchDigitOf(keyInput("¡", { code: "Digit1", metaKey: true, altKey: true }), pick, true), 0);
  assert.equal(matchDigitOf(keyInput("ª", { code: "Digit9", metaKey: true, altKey: true }), pick, true), 8);
  assert.equal(matchDigitOf(keyInput("1", { code: "Digit1", metaKey: true }), pick, true), -1);
  assert.equal(matchDigitOf(keyInput("¡", { code: "Digit1", metaKey: true, altKey: true, isComposing: true }), pick, true), -1);
});

test("currentKeysOf: 変えたキーがあればそのキー（空の並び = 全部外した）。変えられないキーと、1〜9 がそろっていない値は既定のまま", () => {
  const sendNow = localKey({ id: "x.sendNow", title: "いま送る", keys: "mod+Enter", where: "欄" });
  const quit = fixedKey({ id: "x.quit", title: "終了", keys: "mod+q", where: "欄" });
  const nth = localKey({ id: "x.nth", title: "n 番目", keys: digitKeys("ctrl"), digits: true, where: "欄" });
  const overrides = { "x.sendNow": ["ctrl+Enter", "mod+shift+Enter"], "x.quit": ["mod+w"], "x.nth": ["mod+code:Digit1"] };
  assert.deepEqual(currentKeysOf(sendNow, overrides), ["ctrl+Enter", "mod+shift+Enter"]);
  assert.deepEqual(currentKeysOf(quit, overrides), ["mod+q"]);
  assert.deepEqual(currentKeysOf(nth, overrides), digitKeys("ctrl"));
  assert.deepEqual(currentKeysOf(nth, { "x.nth": digitKeys("alt+mod") }), digitKeys("alt+mod"));
  assert.deepEqual(currentKeysOf(sendNow, { "x.sendNow": [] }), []);
  assert.deepEqual(keyLabelsOf(sendNow, { "x.sendNow": [] }, true), []);
  // 宣言の名前（constructor など）と同じ id でも、保存した値だけを見る
  assert.deepEqual(currentKeysOf(localKey({ id: "constructor", title: "テスト", keys: "mod+k", where: "欄" }), {}), ["mod+k"]);
});

test("setEntryKeys・resetAllKeys: 変えたキーを画面の保存に置き、判定・表示が読む。既定と同じ並び・null は変えた値を消す", () => {
  const { ran, make } = recorder();
  const toggle = make("x.toggle", "mod+b");
  const quit = fixedKey({ id: "x.quit", title: "終了", keys: "mod+q", where: "欄" });
  setEntryKeys(toggle, ["mod+shift+b"]);
  setEntryKeys(quit, ["mod+w"]);
  assert.deepEqual(readKeyOverrides(), { "x.toggle": ["mod+shift+b"] });
  assert.deepEqual(keyLabelsOf(toggle, undefined, true), ["⇧⌘B"]);
  assert.equal(runCommandKey(keyInput("b", { metaKey: true }), main, "bubble", [toggle], true), false);
  assert.equal(runCommandKey(keyInput("B", { metaKey: true, shiftKey: true }), main, "bubble", [toggle], true), true);
  assert.deepEqual(ran, ["x.toggle"]);
  setEntryKeys(toggle, ["mod+b"]);
  assert.deepEqual(readKeyOverrides(), {});
  setEntryKeys(toggle, []);
  assert.deepEqual(readKeyOverrides(), { "x.toggle": [] });
  setEntryKeys(toggle, null);
  assert.deepEqual(readKeyOverrides(), {});
  setEntryKeys(toggle, ["ctrl+b"]);
  resetAllKeys();
  assert.deepEqual(readKeyOverrides(), {});
});

test("setKeysOf: いくつかの項目のキーを 1 回の保存で変える（付け替えで、相手から外して自分に付ける）。変えられないキーは何もしない", () => {
  const { make } = recorder();
  const toggle = make("x.toggle", "mod+b");
  const other = make("x.other", "mod+e");
  const quit = fixedKey({ id: "x.quit", title: "終了", keys: "mod+q", where: "欄" });
  let saved = 0;
  const stop = subscribeKeyOverrides(() => saved++);
  setKeysOf([
    { entry: toggle, keys: [] },
    { entry: other, keys: ["mod+e", "mod+b"] },
    { entry: quit, keys: ["mod+w"] },
  ]);
  stop();
  assert.equal(saved, 1);
  assert.deepEqual(readKeyOverrides(), { "x.toggle": [], "x.other": ["mod+e", "mod+b"] });
  setKeysOf([
    { entry: toggle, keys: null },
    { entry: other, keys: ["mod+e"] },
  ]);
  assert.deepEqual(readKeyOverrides(), {});
});

test("keyChipsOf: キーごとに 1 つのチップ。1〜9 をまとめて持つ項目は、修飾キーの組ごとに 1 つ（9 つのキーを持つ）", () => {
  const nth = localKey({ id: "x.n", title: "n 番目", keys: digitKeys("ctrl"), digits: true, where: "欄" });
  const chips = keyChipsOf(nth, [...digitKeys("ctrl"), ...digitKeys("alt+mod")], true);
  assert.deepEqual(chips.map((c) => c.label), ["⌃1〜⌃9", "⌥⌘1〜⌥⌘9"]);
  assert.equal(chips.at(1)?.keys.length, 9);
  assert.deepEqual(keyChipsOf(localKey({ id: "x.p", title: "p", keys: digitKeys(""), digits: true, where: "欄" }), digitKeys(""), true).map((c) => c.label), ["1〜9"]);
  assert.deepEqual(keyChipsOf(localKey({ id: "x.s", title: "s", keys: "mod+n", where: "欄" }), ["mod+n", "shift+mod+t"], true), [
    { label: "⌘N", keys: ["mod+n"] },
    { label: "⇧⌘T", keys: ["shift+mod+t"] },
  ]);
});

test("matchKeyOf: 文字を打たない場所（typing: false）の文字のキーは、その場所の中の文字を打つ欄（名前の欄など）では合わない", () => {
  stubTextFields();
  const next = localKey({ id: "x.next", title: "次の行へ", keys: ["j", "ArrowDown", "alt+code:KeyN"], where: "木", typing: false });
  assert.equal(matchKeyOf(keyInput("j", { target: targetOf(new FakeElement()) }), next, true), true);
  assert.equal(matchKeyOf(keyInput("j", { target: targetOf(new FakeInput()) }), next, true), false);
  assert.equal(matchKeyOf(keyInput("j", { target: targetOf(Object.assign(new FakeElement(), { isContentEditable: true })) }), next, true), false);
  assert.equal(matchKeyOf(keyInput("˜", { code: "KeyN", altKey: true, target: targetOf(new FakeInput()) }), next, true), false);
  // 文字にならないキーは欄の中でも合う
  assert.equal(matchKeyOf(keyInput("ArrowDown", { target: targetOf(new FakeInput()) }), next, true), true);
  // 文字を打つ所のキーは、欄の中でも合う（その欄が受けるキー）
  const field = localKey({ id: "x.wrap", title: "折り返す", keys: "alt+code:KeyZ", where: "エディタ" });
  assert.equal(matchKeyOf(keyInput("Ω", { code: "KeyZ", altKey: true, target: targetOf(new FakeInput()) }), field, true), true);
});

test("useCommandKeys: 変えたキーを読み、変えたら新しいキーを出す（外したら null）", () => {
  const stop = localKey({ id: "x.stop", title: "中断する", keys: "Escape", where: "欄" });
  const shown: (string | null)[] = [];
  const Probe = () => {
    shown.push(useCommandKeys(stop));
    return null;
  };
  setEntryKeys(stop, ["mod+."]);
  renderToString(createElement(Probe));
  setEntryKeys(stop, []);
  renderToString(createElement(Probe));
  assert.equal(shown[0] === "⌘." || shown[0] === "Ctrl+.", true);
  assert.equal(shown[1], null);
});

test("runCommandKey: 1〜9 をまとめて持つ項目は、押した数字の何番目かを ctx.digit で渡す（修飾キーを変えても同じ番目）", () => {
  const got: (number | undefined)[] = [];
  const nth: Command = { id: "x.nth", title: "n 番目", keys: digitKeys("ctrl"), digits: true, run: ({ digit }) => void got.push(digit) };
  assert.equal(runCommandKey(keyInput("3", { code: "Digit3", ctrlKey: true }), main, "bubble", [nth], true), true);
  setEntryKeys(nth, digitKeys("mod+alt"));
  assert.equal(runCommandKey(keyInput("3", { code: "Digit3", ctrlKey: true }), main, "bubble", [nth], true), false);
  assert.equal(runCommandKey(keyInput("£", { code: "Digit3", metaKey: true, altKey: true }), main, "bubble", [nth], true), true);
  assert.deepEqual(got, [2, 2]);
});

test("holdsKeyOf: 押している修飾キーが、いまのキーのどれかの修飾キーとちょうど同じか（修飾キーのないキーは見ない）", () => {
  const sendNow = localKey({ id: "x.sendNow", title: "いま送る", keys: "mod+Enter", where: "欄" });
  const held = (mods: Partial<KeyInput>) => ({ metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });
  assert.equal(holdsKeyOf(held({ metaKey: true }), sendNow, {}, true), true);
  assert.equal(holdsKeyOf(held({ metaKey: true, shiftKey: true }), sendNow, {}, true), false);
  assert.equal(holdsKeyOf(held({}), localKey({ id: "x.send", title: "送る", keys: "Enter", where: "欄" }), {}, true), false);
  assert.equal(holdsKeyOf(held({ ctrlKey: true }), sendNow, { "x.sendNow": ["ctrl+Enter"] }, true), true);
  assert.equal(holdsKeyOf(held({ metaKey: true }), sendNow, { "x.sendNow": ["ctrl+Enter"] }, true), false);
});

test("keyLabel: Enter・Esc・Tab・Space は言葉、矢印・⌫ は記号", () => {
  assert.equal(keyLabel("mod+shift+Enter", true), "⇧⌘Enter");
  assert.equal(keyLabel("shift+Tab", true), "⇧Tab");
  assert.equal(keyLabel("mod+shift+ ", true), "⇧⌘Space");
  assert.equal(keyLabel("mod+Backspace", true), "⌘⌫");
  assert.equal(keyLabel("mod+code:Slash", true), "⌘/");
});

test("useCommandKeys・KeyHint: その場所だけで効くキーは宣言を渡して出す（一覧に入れていなくても出せる）", () => {
  const stop = localKey({ id: "x.stop", title: "中断する", keys: "Escape", where: "欄" });
  let shown: (string | null)[] = [];
  const Probe = () => {
    shown = [useCommandKeys(stop)];
    return null;
  };
  renderToString(createElement(Probe));
  assert.deepEqual(shown, ["Esc"]);
  assert.equal(renderToString(createElement(KeyHint, { command: stop })), '<kbd aria-hidden="true">Esc</kbd>');
});

test("withKey: キーがあれば文に「（キー）」を添え、なければ文だけ（外したキーを「（null）」と出さない）", () => {
  assert.equal(withKey("設定", "⌘,"), "設定（⌘,）");
  assert.equal(withKey("設定", null), "設定");
});

test("keyHints: 「キー で〜」をつなぎ、キーのないものは省く（どれもなければ空で、withKey に渡すと文だけ）", () => {
  assert.equal(keyHints([["Enter", "保存"], ["Esc", "やめる"]]), "Enter で保存・Esc でやめる");
  assert.equal(keyHints([["Enter", "送信"], ["⇧Enter", "改行"]], "、"), "Enter で送信、⇧Enter で改行");
  assert.equal(keyHints([[null, "保存"], ["Esc", "やめる"]]), "Esc でやめる");
  assert.equal(keyHints([[null, "保存"]]), "");
  assert.equal(withKey("未保存", keyHints([[null, "保存"]])), "未保存");
  assert.equal(withKey("未保存", keyHints([["⌘S", "保存"]])), "未保存（⌘S で保存）");
});

test("commandHandler: 出ている部品の操作をすべて呼び、どれかが走らせたら true。なければ・どれも false なら false。has は受ける部品が出ているか", () => {
  const handler = commandHandler<[step: number]>();
  assert.equal(handler.run(1), false);
  assert.equal(handler.has(), false);
  const got: string[] = [];
  const offA = handler.add((step) => void got.push(`a${step}`));
  const offB = handler.add((step) => (got.push(`b${step}`), false));
  assert.equal(handler.has(), true);
  assert.equal(handler.run(1), true);
  offA();
  assert.equal(handler.run(2), false);
  assert.equal(handler.has(), true);
  offB();
  assert.equal(handler.has(), false);
  assert.equal(handler.run(3), false);
  assert.deepEqual(got, ["a1", "b1", "b2"]);
});

test("paletteCommands: group を持ち、そのウィンドウでキーを押して動く操作を一覧の順に出す（別ウィンドウは本体に頼む項目も）。相手を持つ操作は相手を添え、相手がなければ出さない", () => {
  const ran: string[] = [];
  const op = (id: string, extra: Partial<Command> = {}): Command => ({ id, title: id, group: "操作", run: () => {}, ...extra });
  useTestContributions(
    [
      op("t.plain"),
      op("t.noGroup", { group: undefined }),
      op("t.unusable", { when: () => false }),
      op("t.popoutOnly", { windows: "popout" }),
      op("t.forwarded", { fromPopout: "main" }),
      op("t.popoutWhen", { windows: "both", when: (ctx) => ctx.window === "main" }),
      op("t.aimed", { paletteTarget: (ctx) => (ctx.window === "main" ? { name: "ログインを直す", run: () => void ran.push("aimed") } : null) }),
      op("t.noTarget", { paletteTarget: () => null }),
    ].map((c) => commands.item(c)),
  );
  const listed = paletteCommands(main);
  assert.deepEqual(
    listed.map((p) => [p.command.id, p.target?.name ?? null]),
    [
      ["t.plain", null],
      ["t.forwarded", null],
      ["t.popoutWhen", null],
      ["t.aimed", "ログインを直す"],
    ],
  );
  listed[3].target?.run();
  assert.deepEqual(ran, ["aimed"]);
  // 別ウィンドウ: 本体だけの項目は、本体に頼む項目（fromPopout）だけ出す。when が合わない項目（このウィンドウで何もしない）は出さない
  assert.deepEqual(
    paletteCommands({ ...main, window: "popout" }).map((p) => p.command.id),
    ["t.popoutOnly", "t.forwarded"],
  );
});
