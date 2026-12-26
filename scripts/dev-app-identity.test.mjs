// 開発版の名前とアイコン（dev-app-identity.mjs）: 小さなアプリを作って、整える・整っているかを見る（codesign と plutil は macOS だけ）
import assert from "node:assert/strict";
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { applyDevIdentity, hasDevIdentity, staleDevIds } from "./dev-app-identity.mjs";
import { bundleIdOf, DEVELOPMENT_BUNDLE_ID, plistValueOf } from "./mac-privacy.mjs";

const mac = process.platform === "darwin";

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Electron</string>
<key>CFBundleIdentifier</key><string>com.github.Electron</string>
<key>CFBundleName</key><string>Electron</string>
</dict></plist>
`;

function smallApp() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "kickoff-identity-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const bundle = path.join(dir, "Electron.app");
  mkdirSync(path.join(bundle, "Contents", "MacOS"), { recursive: true });
  mkdirSync(path.join(bundle, "Contents", "Resources"));
  copyFileSync("/usr/bin/true", path.join(bundle, "Contents", "MacOS", "Electron"));
  writeFileSync(path.join(bundle, "Contents", "Resources", "electron.icns"), "electron");
  writeFileSync(path.join(bundle, "Contents", "Info.plist"), PLIST);
  const icon = path.join(dir, "icon-dev.icns");
  writeFileSync(icon, "dev");
  return { bundle, icon };
}

test.skipIf(!mac)("整えると、名前・ID・アイコン・署名がそろう", () => {
  const { bundle, icon } = smallApp();
  assert.equal(hasDevIdentity(bundle, icon), false);
  applyDevIdentity(bundle, icon);
  assert.equal(hasDevIdentity(bundle, icon), true);
  assert.equal(bundleIdOf(bundle), DEVELOPMENT_BUNDLE_ID);
  assert.equal(plistValueOf(bundle, "CFBundleName"), "Kickoff Dev");
});

test.skipIf(!mac)("アイコンが変わった・名前と ID は合っていて署名だけが合わないものは、整っていない", () => {
  const { bundle, icon } = smallApp();
  applyDevIdentity(bundle, icon);
  writeFileSync(icon, "dev 2");
  assert.equal(hasDevIdentity(bundle, icon), false);
  applyDevIdentity(bundle, icon);
  assert.equal(hasDevIdentity(bundle, icon), true);
  // 署名は Resources の中身も見る
  appendFileSync(path.join(bundle, "Contents", "Resources", "added.txt"), "x");
  assert.equal(bundleIdOf(bundle), DEVELOPMENT_BUNDLE_ID);
  assert.equal(hasDevIdentity(bundle, icon), false);
});

test("アプリがないときは、整っていない・値は null", () => {
  assert.equal(hasDevIdentity("/nonexistent/Electron.app"), false);
  assert.equal(plistValueOf("/nonexistent/Electron.app", "CFBundleName"), null);
});

test("許可を消す ID に、Electron の既定の ID は入れない", () => {
  assert.deepEqual(staleDevIds(null), [DEVELOPMENT_BUNDLE_ID]);
  assert.deepEqual(staleDevIds("com.github.Electron"), [DEVELOPMENT_BUNDLE_ID]);
  assert.deepEqual(staleDevIds(DEVELOPMENT_BUNDLE_ID), [DEVELOPMENT_BUNDLE_ID]);
  assert.deepEqual(staleDevIds("dev.example.old"), ["dev.example.old", DEVELOPMENT_BUNDLE_ID]);
});
