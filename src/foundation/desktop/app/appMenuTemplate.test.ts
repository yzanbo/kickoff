import assert from "node:assert/strict";
import { test } from "vitest";
import type { MenuItemConstructorOptions } from "electron";
import type { AppMenuItemSpec, AppMenuPassKey } from "@shared/foundation/ipc";
import { appMenuTemplate, sameMenuItems } from "./appMenuTemplate";

const ITEMS: AppMenuItemSpec[] = [
  { id: "panel.closeTab", place: "file", label: "タブを閉じる", accelerators: ["Command+W", "Control+W"] },
  { id: "view.refresh", place: "view", label: "いま見ているものを取り直す", accelerators: ["Command+R"] },
  { id: "view.none", place: "view", label: "キーのない操作", accelerators: [] },
];

function build(items: readonly AppMenuItemSpec[], passKeys: readonly AppMenuPassKey[] = []) {
  const ran: string[] = [];
  const passed: string[] = [];
  let reloaded = 0;
  const template = appMenuTemplate({
    appName: "Kickoff",
    appItems: [],
    helpItems: [],
    items,
    passKeys,
    run: (id) => void ran.push(id),
    pass: (combo) => void passed.push(combo),
    reload: () => void reloaded++,
  });
  const menu = (label: string) => (template.find((m) => m.label === label)?.submenu ?? []) as MenuItemConstructorOptions[];
  return { template, menu, ran, passed, reloads: () => reloaded };
}

/** 項目の名前（区切りは "-"）・キー・見えるか */
const rows = (list: readonly MenuItemConstructorOptions[]) => list.map((i) => [i.type === "separator" ? "-" : i.label, i.accelerator ?? null, i.visible ?? true]);
const click = (item: MenuItemConstructorOptions | undefined) => (item?.click as unknown as () => void)();

test("appMenuTemplate: 画面の操作は置き場所の決まった項目より上に並べ、2 つ目からのキーは隠した項目で受ける", () => {
  const { menu, ran } = build(ITEMS);
  assert.deepEqual(rows(menu("ファイル")), [
    ["タブを閉じる", "Command+W", true],
    ["タブを閉じる", "Control+W", false],
    ["-", null, true],
    ["ウィンドウを閉じる", "Shift+Command+W", true],
  ]);
  assert.deepEqual(rows(menu("表示").slice(0, 3)), [
    ["いま見ているものを取り直す", "Command+R", true],
    ["キーのない操作", null, true],
    ["Kickoff の画面を読み込み直す", null, true],
  ]);
  click(menu("ファイル").at(1));
  click(menu("表示").at(0));
  assert.deepEqual(ran, ["panel.closeTab", "view.refresh"]);
});

test("appMenuTemplate: 画面の操作が届く前も、決まった項目は日本語で並び、画面の読み込み直しはキーなし", () => {
  const { template, menu, reloads } = build([]);
  assert.deepEqual(
    template.map((m) => m.label ?? m.role),
    ["appMenu", "ファイル", "編集", "表示", "ウィンドウ", "ヘルプ"],
  );
  assert.deepEqual(rows(menu("ファイル")), [["ウィンドウを閉じる", "Shift+Command+W", true]]);
  const reload = menu("表示").find((i) => i.label === "Kickoff の画面を読み込み直す");
  assert.equal(reload?.accelerator, undefined);
  click(reload);
  assert.equal(reloads(), 1);
  // ⌘R・⌥⌘I の既定の役割（Kickoff の画面を読み込み直す・開発者ツール）は置かない
  const roles = template.flatMap((m) => (m.submenu as MenuItemConstructorOptions[]).map((i) => i.role));
  for (const role of ["reload", "forceReload", "toggleDevTools"] as const) assert.ok(!roles.includes(role), role);
});

test("appMenuTemplate: 入れ子の文書から戻すキーは「表示」の最後に隠して置き、画面の操作の項目のキーは除く", () => {
  const passKeys: AppMenuPassKey[] = [
    { combo: "mod+k", accelerator: "Command+K" },
    // 画面の操作の項目（タブを閉じる）のキーは、その項目が受ける
    { combo: "ctrl+w", accelerator: "Control+W" },
    { combo: "ctrl+code:Digit3", accelerator: "Control+3" },
  ];
  const { menu, passed } = build(ITEMS, passKeys);
  const hidden = menu("表示").slice(-2);
  assert.deepEqual(
    hidden.map((i) => [i.accelerator, i.visible, i.acceleratorWorksWhenHidden]),
    [
      ["Command+K", false, true],
      ["Control+3", false, true],
    ],
  );
  assert.equal(menu("表示").at(-3)?.role, "togglefullscreen");
  for (const item of hidden) click(item);
  assert.deepEqual(passed, ["mod+k", "ctrl+code:Digit3"]);
});

test("sameMenuItems: 中身が同じなら作り直さない", () => {
  assert.equal(sameMenuItems(ITEMS, structuredClone(ITEMS)), true);
  assert.equal(sameMenuItems(ITEMS, [{ ...ITEMS[0], accelerators: ["Command+W"] }, ...ITEMS.slice(1)]), false);
});
