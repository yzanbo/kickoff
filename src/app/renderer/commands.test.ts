import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { commands, type CommandContext, type KeyEntry } from "@/foundation/ui/commands";
import { runCommandKey } from "@/foundation/ui/commands/runCommands";
import { dialogOpen } from "@/foundation/ui/lib/overlays";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { popoverTarget, stubOverlays } from "@/foundation/ui/testing/overlays";
import { appCommands, historySteps } from "./commands";

// キーの登録の一覧に入れる項目だけ（アプリのメニューの項目は除く）
const list = appCommands.flatMap((c) => (c.point === commands ? [c.value as KeyEntry] : []));
const ctx = (window: "main" | "popout"): CommandContext => ({ window, route: null, projectId: null, dialogOpen });

test("別ウィンドウの ⌘F・⌘⇧S はメインと同じ判定（Mac の ⌃F・⌃⇧S は入力欄に残す）", () => {
  assert.equal(runCommandKey(keyInput("f", { ctrlKey: true }), ctx("popout"), "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("s", { ctrlKey: true, shiftKey: true }), ctx("popout"), "bubble", list, true), false);
  assert.equal(runCommandKey(keyInput("s", { metaKey: true, shiftKey: true }), ctx("popout"), "bubble", list, true), true);
});

/** たどった向きを残す、いまの履歴の 1 歩 */
function recordSteps(): number[] {
  const steps: number[] = [];
  onTestFinished(historySteps.add((step) => void steps.push(step)));
  return steps;
}

test("ブラウザから開いたとき（Mac の外）は ⌘[ ⌘] を Ctrl で受ける", () => {
  stubOverlays();
  const steps = recordSteps();
  assert.equal(runCommandKey(keyInput("[", { ctrlKey: true }), ctx("main"), "bubble", list, false), true);
  assert.equal(runCommandKey(keyInput("]", { ctrlKey: true }), ctx("main"), "bubble", list, false), true);
  assert.equal(runCommandKey(keyInput("[", { metaKey: true }), ctx("main"), "bubble", list, false), false);
  assert.deepEqual(steps, [-1, 1]);
});

test("⌘[ ⌘] は、ダイアログを開いている間（ピントがどこにもなくても）と、ポップオーバーの中では、後ろの画面を替えない（メニューを開いている間は替える）", () => {
  const steps = recordSteps();
  const press = (key: "[" | "]", inside: boolean) => {
    const e = keyInput(key, { metaKey: true, target: popoverTarget(inside) });
    return runCommandKey(e, { ...ctx("main"), event: e as unknown as KeyboardEvent }, "bubble", list, true);
  };
  stubOverlays("dialog[open]");
  assert.deepEqual([press("[", false), press("]", false)], [false, false]);
  stubOverlays();
  assert.deepEqual([press("[", true), press("]", true)], [false, false]);
  assert.deepEqual(steps, []);
  stubOverlays("[role=menu]");
  assert.deepEqual([press("[", false), press("]", false)], [true, true]);
  assert.deepEqual(steps, [-1, 1]);
});
