import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { commands, type KeyEntry } from "@/foundation/ui/commands";
import { runCommandKey } from "@/foundation/ui/commands/runCommands";
import { FakeTextArea, keyInput, stubTextFields, targetOf } from "@/foundation/ui/testing/keyInput";
import { popoverTarget, stubOverlays } from "@/foundation/ui/testing/overlays";
import { contributes } from "./contributes";
import { selectionClears } from "./selection/selectionClears";

const list = contributes.flatMap((c) => (c.point === commands ? [c.value as KeyEntry] : []));

/** target で Esc を押す（選ぶのをやめて、キーを奪ったら true） */
function pressEscape(target: EventTarget | null): boolean {
  const e = keyInput("Escape", { target });
  return runCommandKey(e, { window: "main", route: null, projectId: null, event: e as unknown as KeyboardEvent }, "bubble", list, true);
}

test("Esc で選ぶのをやめる。開いているダイアログ（ピントがどこにもなくても）・メニュー・ポップオーバーと、文字を打つ欄の Esc は、そちらに任せる", () => {
  stubTextFields();
  let cleared = 0;
  onTestFinished(selectionClears.add(() => void (cleared += 1)));

  stubOverlays("dialog[open]");
  assert.equal(pressEscape(popoverTarget(false)), false);
  assert.equal(pressEscape(null), false);
  stubOverlays("[role=menu]");
  assert.equal(pressEscape(popoverTarget(false)), false);
  stubOverlays();
  assert.equal(pressEscape(popoverTarget(true)), false);
  assert.equal(pressEscape(targetOf(new FakeTextArea())), false);
  assert.equal(cleared, 0);

  assert.equal(pressEscape(popoverTarget(false)), true);
  assert.equal(cleared, 1);
});

test("何も選んでいなければ、Esc を奪わない（右の欄を閉じるキーなどに渡す）", () => {
  stubOverlays();
  assert.equal(pressEscape(popoverTarget(false)), false);
});
