import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { drawioAssetPath } from "./drawioEditorPage";

test("drawioAssetPath: 置き場の中の、配る種類のファイルだけを返す（外を指す・隠しファイル・HTML・区切りの崩れは null）", () => {
  const dir = path.resolve("/srv/webapp");
  assert.equal(drawioAssetPath(dir, "js/app.min.js"), path.join(dir, "js", "app.min.js"));
  assert.equal(drawioAssetPath(dir, "resources/dia_ja.txt"), path.join(dir, "resources", "dia_ja.txt"));
  // 符号化された名前は解いてから確かめる
  assert.equal(drawioAssetPath(dir, "img/lib/a%20b.svg"), path.join(dir, "img", "lib", "a b.svg"));
  for (const bad of ["", "../secret.js", "js/../../x.js", "%2e%2e/x.js", ".git/config.txt", "js/.hidden.js", "js//app.min.js", "js\\app.min.js", "index.html", "js/app.min.js%00.png", "%E0%A4%A.js", "js/"]) {
    assert.equal(drawioAssetPath(dir, bad), null, bad);
  }
});
