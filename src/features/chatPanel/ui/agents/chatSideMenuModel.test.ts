import assert from "node:assert/strict";
import { test } from "vitest";
import { inChatSideMenu } from "./chatSideMenuModel";

const files = { places: ["center", "rightSidebar", "chatSide"] };
const changes = { places: ["center", "rightSidebar"] };

test("別ウィンドウでは、右の欄に置ける画面と持ち主が代わりを出す画面を全部出す", () => {
  assert.equal(inChatSideMenu(files, undefined, true), true);
  assert.equal(inChatSideMenu(changes, {}, true), true);
});

test("メインウィンドウでは、持ち主が inMainWindow を付けたものだけ（右サイドバーと二重にしない）", () => {
  assert.equal(inChatSideMenu(files, undefined, false), false);
  assert.equal(inChatSideMenu(changes, {}, false), false);
  assert.equal(inChatSideMenu(files, { inMainWindow: true }, false), true);
});

test("右の欄に置けず代わりもない画面は、どのウィンドウでも出さない", () => {
  assert.equal(inChatSideMenu(changes, undefined, true), false);
  assert.equal(inChatSideMenu(changes, undefined, false), false);
});
