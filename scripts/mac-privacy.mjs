// 仮の署名（ad-hoc）のアプリは、macOS のプライバシーの許可（アクセシビリティ・画面収録）が中身のハッシュ（cdhash）に結びつく。
// 作り直してハッシュが変わると、システム設定ではオンのまま効かなくなり、記録が残っているので macOS も聞き直さない。
// そこでハッシュが変わったときだけ古い記録を消し、次に使ったときに聞き直してもらう（install-app.mjs と ensure-electron.mjs が使う）
import { execFileSync, spawnSync } from "node:child_process";

/** 製品版のアプリ ID（electron-builder.yml の appId と同じ） */
export const PRODUCTION_BUNDLE_ID = "app.nexy.Kickoff";
/** 開発版のアプリ ID（製品版と許可を混ぜないよう分ける） */
export const DEVELOPMENT_BUNDLE_ID = `${PRODUCTION_BUNDLE_ID}.dev`;

/** 消す許可。マイクなどの、記録が合わないと聞き直してくれるものは入れない */
const SERVICES = ["Accessibility", "ScreenCapture"];

/** codesign -dvvv の出力から cdhash を取り出す。署名がないときは null */
export function parseCdhash(output) {
  return /^CDHash=([0-9a-f]+)$/m.exec(output)?.[1] ?? null;
}

/** アプリの cdhash。署名がない・読めないときは null（codesign -d は成功しても詳細を標準エラーに書く） */
export function cdhashOf(appPath) {
  return parseCdhash(spawnSync("codesign", ["-dvvv", appPath], { encoding: "utf8" }).stderr ?? "");
}

/** アプリの Info.plist の値。読めないときは null */
export function plistValueOf(appPath, key) {
  try {
    return execFileSync("plutil", ["-extract", key, "raw", `${appPath}/Contents/Info.plist`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/** アプリの ID（Info.plist の CFBundleIdentifier）。読めないときは null */
export const bundleIdOf = (appPath) => plistValueOf(appPath, "CFBundleIdentifier");

/** tccutil の終了コードの読み方: 0 = 消した / 64 = 一度も起動していない ID で、消す記録がない / ほか（砂場の中の 77 など）= 断られて、記録が残っているかもしれない */
export const resetResultOf = (status) => (status === 0 ? "cleared" : status === 64 ? "nothing" : "denied");

/**
 * その ID のアクセシビリティ・画面収録の許可を消す。消した ID を返す。消す記録のない ID は黙って飛ばす。
 * 断られたときは onDenied を呼ぶ（省けば黙って飛ばす）
 */
export function resetPrivacyPermissions(bundleIds, onDenied = () => undefined) {
  return [...new Set(bundleIds)].filter((id) => {
    // 片方が断られても、もう片方は消す（some で途中で止めない）
    const results = SERVICES.map((service) => resetResultOf(spawnSync("tccutil", ["reset", service, id], { stdio: "ignore" }).status));
    if (results.includes("denied")) onDenied(id);
    return results.includes("cleared");
  });
}
