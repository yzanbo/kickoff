import assert from "node:assert/strict";
import { test } from "vitest";
import { codeMirrorKeyRows, comboOfCodeMirrorKey } from "./codeMirrorKeyList";

test("comboOfCodeMirrorKey: CodeMirror のキーの書き方を、キーの書き方に直す（Mod・Cmd は ⌘、大文字の英字は ⇧ 付き）", () => {
  assert.equal(comboOfCodeMirrorKey("Mod-z"), "mod+z");
  assert.equal(comboOfCodeMirrorKey("Shift-Mod-k"), "shift+mod+k");
  assert.equal(comboOfCodeMirrorKey("Mod-Shift-l"), "shift+mod+l");
  assert.equal(comboOfCodeMirrorKey("Cmd-ArrowLeft"), "mod+ArrowLeft");
  assert.equal(comboOfCodeMirrorKey("Ctrl-A"), "ctrl+shift+a");
  assert.equal(comboOfCodeMirrorKey("Mod-Alt-\\"), "alt+mod+\\");
  assert.equal(comboOfCodeMirrorKey("Mod--"), "mod+-");
  assert.equal(comboOfCodeMirrorKey("Enter"), "Enter");
  assert.equal(comboOfCodeMirrorKey("Ctrl-Space"), "ctrl+ ");
  // 知らない修飾キー・2 つ続けるキーは直さない
  assert.equal(comboOfCodeMirrorKey("Hyper-a"), null);
  assert.equal(comboOfCodeMirrorKey("Mod-k Mod-s"), null);
});

test("codeMirrorKeyRows: アプリの CodeMirror の既定のキーを、日本語の名前とキーの行にする（Mac は mac の指定を先に・shift は ⇧ を足したキー）", () => {
  const mac = codeMirrorKeyRows(true);
  const row = (id: string, rows = mac) => rows.find((r) => r.id === id);
  assert.deepEqual(row("undo"), { id: "undo", title: "元に戻す", keys: ["mod+z"] });
  assert.deepEqual(row("cursorLineBoundaryLeft")?.keys, ["mod+ArrowLeft"]);
  // Tab の字下げと、⇧Tab の字下げを戻す
  assert.ok(row("indentMore")?.keys.includes("Tab"));
  assert.ok(row("indentLess")?.keys.includes("shift+Tab"));
  // 名前の表にないコマンドを残さない（CodeMirror を上げてコマンドが増えたら、名前を足す）
  assert.deepEqual(
    mac.filter((r) => r.title === r.id).map((r) => r.id),
    [],
  );
  // Mac のほかでは key の指定（Mac だけのキーは出さない）
  assert.equal(row("cursorLineBoundaryLeft", codeMirrorKeyRows(false)), undefined);
});
