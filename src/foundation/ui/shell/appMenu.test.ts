import assert from "node:assert/strict";
import { test } from "vitest";
import { localKey, type Command } from "@/foundation/ui/commands";
import { appMenuSpecs, type AppMenuItem } from "./appMenu";

const close: Command = { id: "t.close", title: "タブを閉じる", keys: "mod+w", run: () => {} };
const hardReload = localKey({ id: "t.hard", title: "キャッシュを使わずに読み込み直す", keys: "shift+mod+r", where: "ブラウザのタブ" });
const items: AppMenuItem[] = [
  { id: "t.close", place: "file", order: 10 },
  { id: "t.hard", place: "view", order: 20 },
  // キーの登録の一覧にない項目は渡さない
  { id: "t.none", place: "view", order: 30 },
];

test("appMenuSpecs: キーの登録の一覧の名前と、いまのキーをメニューの書き方で渡す", () => {
  assert.deepEqual(appMenuSpecs(items, [close, hardReload], {}), [
    { id: "t.close", place: "file", label: "タブを閉じる", accelerators: ["Command+W"] },
    { id: "t.hard", place: "view", label: "キャッシュを使わずに読み込み直す", accelerators: ["Shift+Command+R"] },
  ]);
});

test("appMenuSpecs: 変えたキーを読み、全部外したらキーなし。メニューで受けられないキーは省く", () => {
  const specs = appMenuSpecs(items, [close, hardReload], { "t.close": ["mod+w", "ctrl+w", "Escape"], "t.hard": [] });
  assert.deepEqual(
    specs.map((s) => s.accelerators),
    [["Command+W", "Control+W"], []],
  );
});
