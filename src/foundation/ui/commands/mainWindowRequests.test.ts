import assert from "node:assert/strict";
import { test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { runCommandKey } from "./runCommands";
import { commands, digitKeys, runCommand, type Command, type CommandContext } from "./index";
import { mainRequestOf, type MainCommandRequest } from "./mainWindowRequests";

installMemoryStorage();

const main: CommandContext = { window: "main", route: null, projectId: null };
const popout: CommandContext = { window: "popout", route: null, projectId: null };

/** 走らせた id と、本体のウィンドウに頼んだ項目を並べる */
function recorder() {
  const ran: string[] = [];
  const sent: MainCommandRequest[] = [];
  const make = (id: string, keys: Command["keys"], extra: Partial<Command> = {}): Command => ({ id, title: id, keys, run: () => void ran.push(id), ...extra });
  return { ran, sent, make, toMain: (request: MainCommandRequest) => void sent.push(request) };
}

test("runCommandKey: 別ウィンドウで走らせられない fromPopout の項目は本体に頼んでキーを奪い、ほかの本体だけの項目は何もしない", () => {
  const { ran, sent, make, toMain } = recorder();
  const list = [make("palette", "mod+k", { fromPopout: "main" }), make("sidebar", "mod+b")];
  assert.equal(runCommandKey(keyInput("k", { metaKey: true }), popout, "bubble", list, true, toMain), true);
  assert.equal(runCommandKey(keyInput("b", { metaKey: true }), popout, "bubble", list, true, toMain), false);
  // メインのウィンドウでは、そこで走らせる
  assert.equal(runCommandKey(keyInput("k", { metaKey: true }), main, "bubble", list, true, toMain), true);
  assert.deepEqual(ran, ["palette"]);
  assert.deepEqual(sent, [{ id: "palette" }]);
});

test("runCommandKey: 別ウィンドウにあればそこで（run が false なら本体へ）。同じキーのほかの項目が別ウィンドウで走れば、そちらが先", () => {
  const { ran, sent, make, toMain } = recorder();
  let found = true;
  const list = [
    make("focus", "mod+l", { windows: "both", fromPopout: "main", run: () => (ran.push("focus"), found) }),
    make("newChat", "mod+n", { fromPopout: "main" }),
    make("newTab", "mod+n", { windows: "popout" }),
  ];
  assert.equal(runCommandKey(keyInput("l", { metaKey: true }), popout, "bubble", list, true, toMain), true);
  found = false;
  assert.equal(runCommandKey(keyInput("l", { metaKey: true }), popout, "bubble", list, true, toMain), true);
  assert.equal(runCommandKey(keyInput("n", { metaKey: true }), popout, "bubble", list, true, toMain), true);
  assert.deepEqual(ran, ["focus", "focus", "newTab"]);
  assert.deepEqual(sent, [{ id: "focus" }]);
  // メインのウィンドウで run が false なら、何もしない（キーを奪わない）
  assert.equal(runCommandKey(keyInput("l", { metaKey: true }), main, "bubble", list, true, toMain), false);
  assert.deepEqual(sent, [{ id: "focus" }]);
});

test("runCommandKey: 1〜9 をまとめて持つ項目は何番目かも頼み、capture の項目は capture の段階で頼む（先に受けたキーは頼まない）", () => {
  const { sent, make, toMain } = recorder();
  const list = [make("nth", digitKeys("ctrl"), { digits: true, fromPopout: "main" }), make("terminal", "ctrl+shift+code:Backquote", { capture: true, fromPopout: "main" })];
  assert.equal(runCommandKey(keyInput("3", { code: "Digit3", ctrlKey: true }), popout, "bubble", list, true, toMain), true);
  const backquote = keyInput("~", { code: "Backquote", ctrlKey: true, shiftKey: true });
  assert.equal(runCommandKey(backquote, popout, "bubble", list, true, toMain), false);
  assert.equal(runCommandKey(backquote, popout, "capture", list, true, toMain), true);
  assert.equal(runCommandKey(keyInput("3", { code: "Digit3", ctrlKey: true, defaultPrevented: true }), popout, "bubble", list, true, toMain), false);
  assert.deepEqual(sent, [{ id: "nth", digit: 2 }, { id: "terminal" }]);
});

test("runCommand: 別ウィンドウで走らせられない fromPopout の項目は本体に頼んで true（ほかの本体だけの項目は false）", () => {
  const { ran, sent, make, toMain } = recorder();
  useTestContributions([commands.item(make("settings.open", "mod+,", { fromPopout: "main" })), commands.item(make("sidebar.toggle", "mod+b"))]);
  assert.equal(runCommand("settings.open", popout, toMain), true);
  assert.equal(runCommand("sidebar.toggle", popout, toMain), false);
  assert.equal(runCommand("settings.open", main, toMain), true);
  assert.deepEqual(ran, ["settings.open"]);
  assert.deepEqual(sent, [{ id: "settings.open" }]);
});

test("mainRequestOf: 本体に頼むのは、fromPopout の項目を別ウィンドウで押したときだけ（1〜9 の項目は何番目かも）", () => {
  assert.deepEqual(mainRequestOf({ id: "palette", fromPopout: "main" }, popout), { id: "palette" });
  assert.deepEqual(mainRequestOf({ id: "nth", fromPopout: "main" }, { ...popout, digit: 2 }), { id: "nth", digit: 2 });
  assert.equal(mainRequestOf({ id: "palette", fromPopout: "main" }, main), undefined);
  assert.equal(mainRequestOf({ id: "sidebar" }, popout), undefined);
});
