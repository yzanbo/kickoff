import assert from "node:assert/strict";
import { test } from "vitest";
import { stubOverlays } from "@/foundation/ui/testing/overlays";
import { overlayOpen } from "./overlays";

test("overlayOpen: ダイアログかメニューが開いていれば true", () => {
  stubOverlays();
  assert.equal(overlayOpen(), false);
  stubOverlays("dialog[open]");
  assert.equal(overlayOpen(), true);
  stubOverlays("[role=menu]");
  assert.equal(overlayOpen(), true);
});
