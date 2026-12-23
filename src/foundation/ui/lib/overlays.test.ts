import assert from "node:assert/strict";
import { test } from "vitest";
import { popoverTarget, stubOverlays } from "@/foundation/ui/testing/overlays";
import { dialogOpen, inPopover, overlayOpen } from "./overlays";

test("dialogOpen・overlayOpen: ダイアログはどちらも、メニューは overlayOpen だけが見る", () => {
  stubOverlays();
  assert.deepEqual([dialogOpen(), overlayOpen()], [false, false]);
  stubOverlays("dialog[open]");
  assert.deepEqual([dialogOpen(), overlayOpen()], [true, true]);
  stubOverlays("[role=menu]");
  assert.deepEqual([dialogOpen(), overlayOpen()], [false, true]);
});

test("inPopover: 押した所がポップオーバーの中か（押した所がない・要素でない（window など）なら外）", () => {
  assert.equal(inPopover(popoverTarget(true)), true);
  assert.equal(inPopover(popoverTarget(false)), false);
  assert.equal(inPopover(null), false);
  assert.equal(inPopover(undefined), false);
  assert.equal(inPopover({} as EventTarget), false);
});
