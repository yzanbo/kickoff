import assert from "node:assert/strict";
import { test } from "vitest";
import { openLayer } from "@/foundation/ui/lib/overlays";
import { keyInput } from "@/foundation/ui/testing/keyInput";
import { stubOverlays } from "@/foundation/ui/testing/overlays";
import { clearsQueueSelection } from "./useQueueSelection";

const clears = (key = "Escape") => clearsQueueSelection(keyInput(key));

test("clearsQueueSelection: Esc で外す。ダイアログ・ポップオーバーやメニュー（重なりの層）が開いている間は、そちらに任せる", () => {
  stubOverlays();
  assert.deepEqual([clears(), clears("a")], [true, false]);
  const closeLayer = openLayer(() => []);
  assert.equal(clears(), false);
  closeLayer();
  assert.equal(clears(), true);
  stubOverlays("dialog[open]");
  assert.equal(clears(), false);
});

test("clearsQueueSelection: ほかが先に使ったキーでは外さない（並べて出した 2 つのチャットの両方で行を選んでいるとき、1 回で両方を外さない）", () => {
  stubOverlays();
  assert.equal(clearsQueueSelection(keyInput("Escape", { defaultPrevented: true })), false);
});
