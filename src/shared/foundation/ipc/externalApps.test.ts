import assert from "node:assert/strict";
import { test } from "vitest";
import { externalBrowserOf, externalBrowserOfApp } from "./externalApps";

test("externalBrowserOf: 設定の値から一覧の項目を引き、既定のブラウザは一覧にないので null", () => {
  assert.equal(externalBrowserOf("brave")?.app, "Brave Browser");
  assert.equal(externalBrowserOf("chrome")?.label, "Google Chrome");
  assert.equal(externalBrowserOf("default"), null);
});

test("externalBrowserOfApp: アプリの名前から id を引き、一覧にない・分からない名前は null", () => {
  assert.equal(externalBrowserOfApp("Safari"), "safari");
  assert.equal(externalBrowserOfApp("Brave Browser"), "brave");
  assert.equal(externalBrowserOfApp("Brave"), null);
  assert.equal(externalBrowserOfApp(null), null);
});
