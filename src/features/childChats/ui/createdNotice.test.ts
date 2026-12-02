import assert from "node:assert/strict";
import { test } from "vitest";
import { cardWhere } from "./createdNotice";

test("作ったカードの場所: 見えている範囲に入っていれば shown、上・下に外れていれば above・below、描いていなければ away", () => {
  const view = { top: 100, bottom: 600 };
  assert.equal(cardWhere({ top: 300, bottom: 360 }, view), "shown");
  assert.equal(cardWhere({ top: 20, bottom: 80 }, view), "above");
  assert.equal(cardWhere({ top: 700, bottom: 760 }, view), "below");
  // 端に少し覗いているだけなら、見えているに数えない
  assert.equal(cardWhere({ top: 50, bottom: 110 }, view), "above");
  assert.equal(cardWhere({ top: 590, bottom: 650 }, view), "below");
  assert.equal(cardWhere(null, view), "away");
});
