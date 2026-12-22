import assert from "node:assert/strict";
import { test } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/chat/ui/storage";
import { chatOpenPlace, resolveOpenPlace } from "./openChat";

installMemoryStorage();

test("開く場所は、設定の場所を置けるときだけそこにし、置けなければ右の欄、それもだめなら流れの中（設定 × 置ける場所の 9 通り）", () => {
  const caps = [
    { canSide: true, canWindow: true },
    { canSide: true, canWindow: false },
    { canSide: false, canWindow: true },
  ];
  const got = (["inline", "side", "window"] as const).map((setting) => caps.map((c) => resolveOpenPlace(setting, c)));
  assert.deepEqual(got, [
    ["inline", "inline", "inline"],
    ["side", "side", "inline"],
    ["window", "side", "window"],
  ]);
});

test("親のないチャットは設定によらずチャットのパネル、子チャットは設定の場所（別ウィンドウを開けなければ右の欄）", () => {
  const root = { parent_chat_id: null };
  const child = { parent_chat_id: 1 };
  const got = (["inline", "side", "window"] as const).map((setting) => {
    writeSetting(storage.settings.childOpenIn, setting);
    return [chatOpenPlace(root, "auto", true), chatOpenPlace({}, "auto", true), chatOpenPlace(child, "auto", true), chatOpenPlace(child, "auto", false)];
  });
  assert.deepEqual(got, [
    ["tab", "tab", "inline", "inline"],
    ["tab", "tab", "side", "side"],
    ["tab", "tab", "window", "side"],
  ]);
});

test("選んだ場所は設定より先（tab は子チャットでもチャットのパネル、side・window は親のないチャットでもその場所）", () => {
  writeSetting(storage.settings.childOpenIn, "window");
  assert.equal(chatOpenPlace({ parent_chat_id: 1 }, "tab", true), "tab");
  assert.equal(chatOpenPlace({ parent_chat_id: null }, "side", true), "side");
  assert.equal(chatOpenPlace({ parent_chat_id: null }, "window", true), "window");
  assert.equal(chatOpenPlace({ parent_chat_id: null }, "window", false), "side");
});
