import assert from "node:assert/strict";
import { test } from "vitest";
import { sectionOfItem, settingsItemHint, shownInCommon, usableSettings, type SettingsItemName, type SettingsSectionName } from "./settingsNames";

/** アプリの節 1 つ・プロジェクトの節 2 つ（参照資料だけ共通にも出す）とその欄（入る節のない欄も 1 つ） */
const sections: SettingsSectionName[] = [
  { scope: "app", id: "display", label: "表示", words: ["ひょうじ"] },
  { scope: "project", id: "refs", label: "参照資料", words: ["さんしょうしりょう"], common: true },
  { scope: "project", id: "github", label: "GitHub", words: ["github"] },
];
const items: SettingsItemName[] = [
  { scope: "app", section: "display", id: "settings.theme", label: "テーマ", words: ["theme"] },
  { scope: "project", section: "refs", id: "projects.addReference", label: "フォルダ・ファイルを追加", words: ["references"], common: true },
  { scope: "project", section: "refs", id: "projects.refNote", label: "補足", words: ["note"] },
  { scope: "project", section: "github", id: "github.account", label: "アカウント", words: ["account"], common: true },
  { scope: "app", section: "gone", id: "x.lost", label: "迷子", words: ["lost"] },
];
const ids = (list: readonly { id: string }[]) => list.map((n) => n.id);

test("shownInCommon: 共通では common の印を付けた項目だけ、ほかは全部", () => {
  assert.equal(shownInCommon({ common: true }, true), true);
  assert.equal(shownInCommon({}, true), false);
  assert.equal(shownInCommon({ common: false }, true), false);
  assert.equal(shownInCommon({}, false), true);
});

test("usableSettings: アプリの設定はいつも、共通ではプロジェクトの設定を共通にも出すものだけ。欄は入る節が使えるものだけで、並びは渡した順", () => {
  const plain = usableSettings({ sections, items }, false);
  assert.deepEqual(ids(plain.sections), ["display", "refs", "github"]);
  assert.deepEqual(ids(plain.items), ["settings.theme", "projects.addReference", "projects.refNote", "github.account"]);
  const common = usableSettings({ sections, items }, true);
  assert.deepEqual(ids(common.sections), ["display", "refs"]);
  // GitHub の節は共通に出さないので、common を付けた欄でも出さない
  assert.deepEqual(ids(common.items), ["settings.theme", "projects.addReference"]);
});

test("sectionOfItem・settingsItemHint: 欄の入る節は同じ scope の同じ id。添える文は置き場の呼び名と節の名前", () => {
  assert.equal(sectionOfItem(sections, items[1])?.label, "参照資料");
  assert.equal(sectionOfItem(sections, { scope: "app", section: "refs" }), undefined);
  assert.equal(sectionOfItem(sections, items[4]), undefined);
  assert.equal(settingsItemHint("kickoff の設定", "参照資料"), "kickoff の設定の「参照資料」");
});
