import assert from "node:assert/strict";
import { test } from "vitest";
import { localKey } from "@/foundation/ui/commands";
import { comboOfMonacoChords, monacoKeybinding, monacoKeybindings, type MonacoKeyTable } from "./monacoKeys";

/** Monaco の KeyMod・KeyCode の中身だけ（数は Monaco と同じ。テストで使う名前だけを入れる） */
const table: MonacoKeyTable = {
  KeyMod: { CtrlCmd: 2048, Shift: 1024, Alt: 512, WinCtrl: 256 },
  KeyCode: { Enter: 3, Escape: 9, Space: 10, UpArrow: 16, Digit1: 22, KeyF: 36, KeyS: 49, KeyZ: 56, F2: 60, Semicolon: 85, Period: 89, Backquote: 91 },
};

test("monacoKeybinding: 修飾キーは mod → CtrlCmd・ctrl → WinCtrl・shift → Shift・alt → Alt に、キーは英字・数字・名前・矢印・記号・キーの位置を Monaco のキーに直す", () => {
  assert.equal(monacoKeybinding("mod+s", table), 2048 | 49);
  // 1 文字の英字は大文字・小文字を区別しない（keyCombo の判定と同じ）
  assert.equal(monacoKeybinding("mod+S", table), 2048 | 49);
  assert.equal(monacoKeybinding("alt+code:KeyZ", table), 512 | 56);
  // 2 回押すキーは Monaco に渡さない（Kickoff が先に受ける）
  assert.equal(monacoKeybinding("mod+k mod+s", table), null);
  assert.equal(monacoKeybinding("alt+mod+code:KeyF", table), 512 | 2048 | 36);
  assert.equal(monacoKeybinding("ctrl+shift+Enter", table), 256 | 1024 | 3);
  assert.equal(monacoKeybinding("Escape", table), 9);
  assert.equal(monacoKeybinding(" ", table), 10);
  assert.equal(monacoKeybinding("ArrowUp", table), 16);
  assert.equal(monacoKeybinding("mod+1", table), 2048 | 22);
  assert.equal(monacoKeybinding("code:Digit1", table), 22);
  assert.equal(monacoKeybinding("F2", table), 60);
  // ⇧ なしで出る記号は、US 配列のそのキーの位置
  assert.equal(monacoKeybinding("mod+;", table), 2048 | 85);
  assert.equal(monacoKeybinding("ctrl+`", table), 256 | 91);
  assert.equal(monacoKeybinding("mod+shift+code:Period", table), 2048 | 1024 | 89);
});

test("monacoKeybinding: 直せないキーは null（⇧ で出る記号・押すキーでないもの・修飾キーだけ・渡した KeyCode にないキー・書き方にない修飾キー）", () => {
  assert.equal(monacoKeybinding("mod++", table), null);
  assert.equal(monacoKeybinding("mod+?", table), null);
  assert.equal(monacoKeybinding("click", table), null);
  assert.equal(monacoKeybinding("mod+Shift", table), null);
  assert.equal(monacoKeybinding("mod+k", table), null);
  assert.equal(monacoKeybinding("meta+s", table), null);
});

test("monacoKeybindings: 項目のいまのキーを書いた順に Monaco のキーにし、直せないキーは省く", () => {
  const entry = localKey({ id: "test.monacoKeys", title: "テスト", keys: ["mod+s", "mod++", "alt+code:KeyZ"], where: "欄" });
  assert.deepEqual(monacoKeybindings(entry, table), [2048 | 49, 512 | 56]);
  assert.deepEqual(monacoKeybindings(localKey({ id: "test.monacoKeysNone", title: "テスト", keys: [], where: "欄" }), table), []);
});

/** Monaco のキーの 1 回分（テストで書きやすく。修飾キーは並べた名前で） */
const chord = (name: string, ...mods: ("ctrl" | "shift" | "alt" | "meta")[]) => ({
  name,
  ctrlKey: mods.includes("ctrl"),
  shiftKey: mods.includes("shift"),
  altKey: mods.includes("alt"),
  metaKey: mods.includes("meta"),
});

test("comboOfMonacoChords: Monaco の既定のキーを、キーの書き方に直す（⌘ は mod・Control は ctrl。2 回続けるキーは 2 つ続けるキーに）", () => {
  assert.equal(comboOfMonacoChords([chord("K", "meta")]), "mod+k");
  assert.equal(comboOfMonacoChords([chord("UpArrow", "alt", "shift")]), "alt+shift+ArrowUp");
  assert.equal(comboOfMonacoChords([chord("Space", "ctrl")]), "ctrl+ ");
  assert.equal(comboOfMonacoChords([chord("Escape")]), "Escape");
  assert.equal(comboOfMonacoChords([chord("F12", "shift")]), "shift+F12");
  assert.equal(comboOfMonacoChords([chord("/", "meta")]), "mod+/");
  assert.equal(comboOfMonacoChords([chord("K", "meta"), chord("C", "meta")]), "mod+k mod+c");
  assert.equal(comboOfMonacoChords([chord("K", "meta"), chord("F12")]), "mod+k F12");
  // 書き方に直せないキー（テンキー・メディアのキー）を含めば null
  assert.equal(comboOfMonacoChords([chord("NumPad_Add", "meta")]), null);
  assert.equal(comboOfMonacoChords([chord("K", "meta"), chord("NumPad_Add")]), null);
  assert.equal(comboOfMonacoChords([]), null);
});
