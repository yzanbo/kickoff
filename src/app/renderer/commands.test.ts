import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { commands, type CommandContext, type KeyEntry } from "@/foundation/ui/commands";
import { runCommandKey } from "@/foundation/ui/commands/runCommands";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { appCommands, historySteps } from "./commands";

// キーの登録の一覧に入れる項目だけ（アプリのメニューの項目は除く）
const list = appCommands.flatMap((c) => (c.point === commands ? [c.value as KeyEntry] : []));
const ctx = (window: "main" | "popout"): CommandContext => ({ window, route: null, projectId: null });

test("別ウィンドウの ⌘F・⌘⇧S はメインと同じ判定（Mac の ⌃F・⌃⇧S は入力欄に残す）", () => {
  assert.equal(runCommandKey(keyInput("f", { ctrlKey: true }), ctx("popout"), "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("s", { ctrlKey: true, shiftKey: true }), ctx("popout"), "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("s", { metaKey: true, shiftKey: true }), ctx("popout"), "bubble", list, true), true);
});

test("ブラウザから開いたとき（Mac の外）は ⌘[ ⌘] を Ctrl で受ける", () => {
  const steps: number[] = [];
  onTestFinished(historySteps.add((step) => void steps.push(step)));
  assert.equal(runCommandKey(keyInput("[", { ctrlKey: true }), ctx("main"), "bubble", list, false), true);
  assert.equal(runCommandKey(keyInput("]", { ctrlKey: true }), ctx("main"), "bubble", list, false), true);
  assert.equal(runCommandKey(keyInput("[", { metaKey: true }), ctx("main"), "bubble", list, false), false);
  assert.deepEqual(steps, [-1, 1]);
});
