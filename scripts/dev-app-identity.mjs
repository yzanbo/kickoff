// 開発中に起動する Electron.app の名前とアイコンを「Kickoff Dev」に、アプリ ID を開発版のものにする（Dock・メニューバー・⌘Tab に「Electron」と出ないように。
// インストールした Kickoff と同時に動かすので、名前と DEV の印のアイコンで見分ける。名前は src/foundation/core/system/appEnv.ts の development と同じ）。
// 署名は、途中で止まると流し直しても直らず、同時に 2 つ流すと両方失敗する。node_modules の中の本体には直に使わず、
// ensure-electron.mjs が写しに使ってから入れ替える。ビルドしたアプリは electron-builder.yml と build/icon.icns で決まる
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, utimesSync } from "node:fs";
import path from "node:path";
import { DEVELOPMENT_BUNDLE_ID, plistValueOf } from "./mac-privacy.mjs";

const NAME = "Kickoff Dev";
/** Electron の既定の ID。ほかの Electron 製アプリと共通 */
const ELECTRON_BUNDLE_ID = "com.github.Electron";
const DEVELOPMENT_ICON = path.join(import.meta.dirname, "..", "build", "icon-dev.icns");

/** Info.plist に入れる値。中の Helper は外のアプリの ID を使うので、替えるのは外の Info.plist だけでよい */
const PLIST_VALUES = { CFBundleName: NAME, CFBundleDisplayName: NAME, CFBundleIdentifier: DEVELOPMENT_BUNDLE_ID };

const iconOf = (bundle) => path.join(bundle, "Contents", "Resources", "electron.icns");

function sameFile(a, b) {
  try {
    return readFileSync(a).equals(readFileSync(b));
  } catch {
    return false;
  }
}

/** 名前・ID・アイコンが開発版のもので、署名も合っているか（名前を替えたあと、署名の途中で止まったものは false） */
export function hasDevIdentity(bundle, icon = DEVELOPMENT_ICON) {
  return (
    Object.entries(PLIST_VALUES).every(([key, value]) => plistValueOf(bundle, key) === value) &&
    sameFile(icon, iconOf(bundle)) &&
    spawnSync("codesign", ["--verify", "--deep", "--strict", bundle], { stdio: "ignore" }).status === 0
  );
}

/** 名前・ID・アイコンを開発版のものにして署名し直す。できなければ例外（中途半端な状態で残るので、写しに使う） */
export function applyDevIdentity(bundle, icon = DEVELOPMENT_ICON) {
  const plist = path.join(bundle, "Contents", "Info.plist");
  for (const [key, value] of Object.entries(PLIST_VALUES)) execFileSync("plutil", ["-replace", key, "-string", value, plist]);
  copyFileSync(icon, iconOf(bundle));
  // Info.plist を書き換えると署名が合わなくなるので、手元用の署名（ad-hoc）をし直す
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle], { stdio: "ignore" });
  // Finder・Dock がアイコンを読み直すよう、更新日時を変える
  const now = new Date();
  utimesSync(bundle, now, now);
  if (!hasDevIdentity(bundle, icon)) throw new Error("整えたあとの名前・アイコン・署名が合いません");
}

/** 許可を消す ID。前の本体が別の ID ならそれも（Electron の既定の ID は、ほかのアプリの許可まで消えるので入れない） */
export const staleDevIds = (previousId) => [...new Set([previousId, DEVELOPMENT_BUNDLE_ID])].filter((id) => id !== null && id !== ELECTRON_BUNDLE_ID);
