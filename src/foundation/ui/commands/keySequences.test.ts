import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { localKey, type Command, type CommandContext } from "./commands";
import { pendingStep, runDoubleTap, runSequenceKey, sequenceKeysOf, stopWaiting } from "./keySequences";
import type { MainCommandRequest } from "./mainWindowRequests";

installMemoryStorage();

const main: CommandContext = { window: "main", route: null, projectId: null };

/** 走った操作の id を順に覚える一覧（save は ⌘K ⌘S・find は ⌘K F・search は ⇧⇧） */
function setup() {
  const ran: string[] = [];
  const command = (id: string, keys: string, extra: Partial<Command> = {}): Command => ({ id, title: id, keys, run: () => void ran.push(id), ...extra });
  const list = [
    command("save", "mod+k mod+s"),
    command("find", "mod+k f"),
    command("search", "shift shift"),
    command("plain", "mod+s"),
    localKey({ id: "local", title: "その場所", keys: "mod+k", where: "ブラウザのタブ" }),
  ];
  onTestFinished(stopWaiting);
  return { ran, list };
}

test("runSequenceKey: 1 つ目で待ち始め、2 つ目に合う操作を走らせる（どちらのキーもほかへ渡さない）", () => {
  const { ran, list } = setup();
  assert.equal(runSequenceKey(keyInput("k", { metaKey: true }), main, list, true), true);
  assert.equal(pendingStep.get(), "mod+k");
  assert.equal(runSequenceKey(keyInput("s", { metaKey: true }), main, list, true), true);
  assert.deepEqual(ran, ["save"]);
  assert.equal(pendingStep.get(), null);
  // 2 つ目は修飾キーなしも
  runSequenceKey(keyInput("k", { metaKey: true }), main, list, true);
  runSequenceKey(keyInput("f"), main, list, true);
  assert.deepEqual(ran, ["save", "find"]);
});

test("runSequenceKey: 待っている間、修飾キーだけは待ち続け、Esc・合わないキーはやめてキーを捨てる", () => {
  const { ran, list } = setup();
  runSequenceKey(keyInput("k", { metaKey: true }), main, list, true);
  assert.equal(runSequenceKey(keyInput("Meta", { metaKey: true }), main, list, true), false);
  assert.equal(pendingStep.get(), "mod+k");
  // 1 つ目を押し続けた繰り返しは止めるだけで待ち続ける
  assert.equal(runSequenceKey({ ...keyInput("k", { metaKey: true }), repeat: true }, main, list, true), true);
  assert.equal(pendingStep.get(), "mod+k");
  assert.equal(runSequenceKey(keyInput("Escape"), main, list, true), true);
  assert.equal(pendingStep.get(), null);
  runSequenceKey(keyInput("k", { metaKey: true }), main, list, true);
  assert.equal(runSequenceKey(keyInput("x"), main, list, true), true);
  assert.deepEqual(ran, []);
});

test("runSequenceKey: 1 つ目でないキー・押し続けの繰り返し・変換中は待ち始めない（ほかの決まりに任せる）", () => {
  const { list } = setup();
  assert.equal(runSequenceKey(keyInput("s", { metaKey: true }), main, list, true), false);
  assert.equal(runSequenceKey({ ...keyInput("k", { metaKey: true }), repeat: true }, main, list, true), false);
  assert.equal(runSequenceKey(keyInput("k", { metaKey: true, isComposing: true }), main, list, true), false);
  assert.equal(pendingStep.get(), null);
});

test("runSequenceKey: ダイアログの後ろの画面の操作しかなければ待ち始めない（中の欄にキーを渡す）。上でも効くものがあれば待ち、2 つ目でもそれだけを走らせる", () => {
  const { ran, list } = setup();
  const behind = { ...main, dialogOpen: () => true };
  assert.equal(runSequenceKey(keyInput("k", { metaKey: true }), behind, list, true), false);
  assert.equal(pendingStep.get(), null);
  const over = list.map((entry) => (entry.id === "save" ? { ...entry, overDialog: true } : entry) as typeof entry);
  assert.equal(runSequenceKey(keyInput("k", { metaKey: true }), behind, over, true), true);
  runSequenceKey(keyInput("f"), behind, over, true);
  runSequenceKey(keyInput("k", { metaKey: true }), behind, over, true);
  runSequenceKey(keyInput("s", { metaKey: true }), behind, over, true);
  assert.equal(runDoubleTap("shift", behind, over), false);
  assert.deepEqual(ran, ["save"]);
});

test("runSequenceKey: 2 つ目の操作が別ウィンドウで走らせられなければ、本体に頼む", () => {
  const { list } = setup();
  const requests: MainCommandRequest[] = [];
  const popoutList = [{ ...list[0], windows: "main", fromPopout: "main" } as Command];
  const popout: CommandContext = { window: "popout", route: null, projectId: null };
  runSequenceKey(keyInput("k", { metaKey: true }), popout, popoutList, true, (r) => requests.push(r));
  runSequenceKey(keyInput("s", { metaKey: true }), popout, popoutList, true, (r) => requests.push(r));
  assert.deepEqual(
    requests.map((r) => r.id),
    ["save"],
  );
});

test("runDoubleTap: その修飾キー 2 回の操作を走らせる。なければ走らせない", () => {
  const { ran, list } = setup();
  assert.equal(runDoubleTap("shift", main, list), true);
  assert.equal(runDoubleTap("mod", main, list), false);
  assert.deepEqual(ran, ["search"]);
});

test("sequenceKeysOf: どこでも効く操作の 2 つ続けるキーの 1 つ目（同じ押し方は 1 つ）と修飾キー 2 回の修飾キー。変えたキーを読む", () => {
  const { list } = setup();
  assert.deepEqual(sequenceKeysOf(list, {}), { firstSteps: ["mod+k"], taps: ["shift"] });
  assert.deepEqual(sequenceKeysOf(list, { save: ["alt+k mod+s"], search: ["mod mod"] }), { firstSteps: ["alt+k", "mod+k"], taps: ["mod"] });
});
