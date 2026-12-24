import assert from "node:assert/strict";
import { test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { commands, paletteCommands, runCommand, runRequested, type Command, type CommandContext } from "./index";
import type { MainCommandRequest } from "./mainWindowRequests";
import { runCommandKey } from "./runCommands";

installMemoryStorage();

const main: CommandContext = { window: "main", route: null, projectId: null };

test("runCommandKey: ダイアログを開いている間は、上でも効くもの（overDialog）だけを走らせる（後ろの画面の操作は走らせず、本体に頼みもせず、キーも奪わない）", () => {
  const ran: string[] = [];
  const sent: MainCommandRequest[] = [];
  const make = (id: string, keys: string, extra: Partial<Command> = {}): Command => ({ id, title: id, keys, windows: "both", run: () => void ran.push(id), ...extra });
  const list = [
    make("newChat", "mod+n", { fromPopout: "main" }),
    make("palette", "mod+k", { overDialog: true }),
    make("settings", "mod+,", { windows: "main", fromPopout: "main", overDialog: true }),
    make("allNotes", "mod+e", { windows: "main", fromPopout: "main" }),
  ];
  const press = (key: string, ctx: CommandContext) => runCommandKey(keyInput(key, { metaKey: true }), ctx, "bubble", list, true, (request) => void sent.push(request));
  const behind = { ...main, dialogOpen: () => true };
  assert.deepEqual([press("n", behind), press("k", behind)], [false, true]);
  assert.deepEqual(ran, ["palette"]);
  // 別ウィンドウにダイアログを出している間
  const popout: CommandContext = { ...behind, window: "popout" };
  assert.deepEqual([press("n", popout), press("e", popout), press(",", popout)], [false, false, true]);
  assert.deepEqual(sent, [{ id: "settings" }]);
  // 閉じたら効く
  assert.equal(press("n", { ...main, dialogOpen: () => false }), true);
  assert.deepEqual(ran, ["palette", "newChat"]);
});

test("runRequested: アプリのメニュー・別ウィンドウからの頼みも、ダイアログの後ろの画面の操作は走らせない（⌘K の行・ボタンの runCommand は走らせる）", () => {
  const ran: string[] = [];
  const op = (id: string, extra: Partial<Command> = {}): Command => ({ id, title: id, run: () => void ran.push(id), ...extra });
  useTestContributions([op("t.closeTab"), op("t.refresh", { overDialog: true })].map((c) => commands.item(c)));
  const behind = { ...main, dialogOpen: () => true };
  runRequested("t.closeTab", behind);
  runRequested("t.refresh", behind);
  runRequested("t.unknown", behind);
  assert.deepEqual(ran, ["t.refresh"]);
  runRequested("t.closeTab", main);
  runCommand("t.closeTab", behind);
  assert.deepEqual(ran, ["t.refresh", "t.closeTab", "t.closeTab"]);
});

test("paletteCommands: paletteTargets は相手ごとに 1 行ずつ出し、相手が空なら出さない", () => {
  const ran: string[] = [];
  const op = (id: string, extra: Partial<Command> = {}): Command => ({ id, title: id, group: "操作", run: () => {}, ...extra });
  const target = (key: string) => ({ key, name: key, detail: `${key} のノート`, run: () => void ran.push(key) });
  useTestContributions([op("t.many", { paletteTargets: () => [target("a"), target("b")] }), op("t.none", { paletteTargets: () => [] })].map((c) => commands.item(c)));
  const listed = paletteCommands(main);
  assert.deepEqual(
    listed.map((p) => [p.command.id, p.target?.key]),
    [
      ["t.many", "a"],
      ["t.many", "b"],
    ],
  );
  listed[1].target?.run();
  assert.deepEqual(ran, ["b"]);
});
