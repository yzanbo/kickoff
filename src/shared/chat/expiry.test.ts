import assert from "node:assert/strict";
import { test } from "vitest";
import { archiveExpiryNote, deleteKeepNote } from "./expiry";

test("アーカイブ・削除の確かめ: 固定していなければ固定を勧め、固定していれば外れることだけを伝える", () => {
  assert.equal(archiveExpiryNote(""), "30 日たつと、ゴミ箱に入ります（その前の 7 日は「もうすぐ消えるチャット」に出ます）。ずっと残したいときは、アーカイブせずに固定してください。");
  assert.equal(archiveExpiryNote("固定も外れます。"), "固定も外れます。30 日たつと、ゴミ箱に入ります（その前の 7 日は「もうすぐ消えるチャット」に出ます）。");
  assert.equal(deleteKeepNote(""), "ずっと残したいときは、削除せずに固定してください。");
  assert.equal(deleteKeepNote("固定も外れます。"), "固定も外れます。");
});
