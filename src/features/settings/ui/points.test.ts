import { onTestFinished, test } from "vitest";
import assert from "node:assert/strict";
import { Settings } from "lucide-react";
import { swapContributions } from "@/foundation/ui/points";
import { isSettingsItem, projectSettingsSections, SETTINGS_SLOTS, settingsItems, settingsItemsOf, settingsSections, settingsSectionsOf, settingsSlots, settingsSlotsOf, type SettingsSectionDef } from "./points";

const Empty = () => null;
const section = (id: string, scope: SettingsSectionDef["scope"], order: number, common?: boolean) =>
  settingsSections.item({ id, scope, label: id, words: [], icon: Settings, order, Component: Empty, ...(common ? { common } : {}) });
const item = (id: string, scope: SettingsSectionDef["scope"], sectionId: string, order: number, after?: string) =>
  settingsItems.item({ id, scope, section: sectionId, label: id, words: [], order, ...(after !== undefined ? { after } : {}), Component: Empty });

test("設定の節は scope ごとに order の順、欄は入れる節（scope と節）ごとに order の順に並ぶ", () => {
  onTestFinished(
    swapContributions([
      section("ai", "app", 20),
      section("general", "app", 10),
      section("general", "project", 10),
      item("b", "app", "general", 2),
      item("a", "app", "general", 1),
      item("c", "app", "ai", 0),
      item("p", "project", "general", 0),
    ]),
  );
  assert.deepEqual(settingsSectionsOf("app").map((s) => s.id), ["general", "ai"]);
  assert.deepEqual(settingsSectionsOf("project").map((s) => s.id), ["general"]);
  assert.deepEqual(settingsItemsOf("app", "general").map((i) => i.id), ["a", "b"]);
  assert.deepEqual(settingsItemsOf("project", "general").map((i) => i.id), ["p"]);
  // 外から指して開いたものが登録した欄か（欄でない目印は節の中の行・カードとして見せるだけ）
  assert.equal(isSettingsItem("a"), true);
  assert.equal(isSettingsItem("ai.connection.claude"), false);
});

test("プロジェクトの設定の節: ふつうのプロジェクトは全部、共通は common を付けた節だけ", () => {
  onTestFinished(swapContributions([section("basic", "project", 10, true), section("github", "project", 40), section("ai", "project", 30, true), section("danger", "project", 90), section("ai", "app", 20)]));
  assert.deepEqual(projectSettingsSections(false).map((s) => s.id), ["basic", "ai", "github", "danger"]);
  assert.deepEqual(projectSettingsSections(true).map((s) => s.id), ["basic", "ai"]);
});

test("同じ scope に同じ名前の節を 2 つ入れると断る", () => {
  assert.throws(() => onTestFinished(swapContributions([section("ai", "app", 1), section("ai", "app", 2)])), /同じ key「app:ai」/);
});

test("節の外の場所: 場所ごとに order の順（設定の項目ではないので欄の一覧には入らない）", () => {
  onTestFinished(
    swapContributions([
      settingsSlots.item({ id: "late", slot: SETTINGS_SLOTS.dialogTop, order: 20, Component: Empty }),
      settingsSlots.item({ id: "early", slot: SETTINGS_SLOTS.dialogTop, order: 10, Component: Empty }),
      settingsSlots.item({ id: "badge", slot: SETTINGS_SLOTS.buttonBadge, order: 10, Component: Empty }),
    ]),
  );
  assert.deepEqual(settingsSlotsOf(SETTINGS_SLOTS.dialogTop).map((i) => i.id), ["early", "late"]);
  assert.deepEqual(settingsSlotsOf(SETTINGS_SLOTS.buttonBadge).map((i) => i.id), ["badge"]);
  assert.equal(isSettingsItem("early"), false);
});

test("節の途中の差し込み先: after 未指定は既定の settingsItemsOf(scope, section) に入り、after 指定は一致する settingsItemsOf(scope, section, after) だけで引ける", () => {
  onTestFinished(
    swapContributions([
      item("base1", "app", "chats", 10),
      item("base2", "app", "chats", 30),
      item("afterA2", "app", "chats", 20, "chat.confirmDelete"),
      item("afterA1", "app", "chats", 5, "chat.confirmDelete"),
      item("afterB", "app", "chats", 1, "chat.autoArchive"),
    ]),
  );
  assert.deepEqual(settingsItemsOf("app", "chats").map((i) => i.id), ["base1", "base2"]);
  assert.deepEqual(settingsItemsOf("app", "chats", "chat.confirmDelete").map((i) => i.id), ["afterA1", "afterA2"]);
  assert.deepEqual(settingsItemsOf("app", "chats", "chat.autoArchive").map((i) => i.id), ["afterB"]);
  assert.deepEqual(settingsItemsOf("app", "chats", "missing"), []);
});
