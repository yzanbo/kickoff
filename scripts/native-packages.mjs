// Swift のパッケージで作る補助コマンド（native/<名前>/Package.swift。外の Swift のパッケージに頼るもの）を、ビルドのときに out/native/<名前> へ作る。
// 入力（パッケージのフォルダの中身・Swift のバージョン）が前と同じなら作り直さない（依存を取りに行くと数十秒かかるため）。
// 依存のバージョンは Package.resolved で固定し、それ以外のバージョンを使わせない。Swift 6.2 より古い Mac では作らない（trait を使う依存のため）。
// 作れなくてもビルドは止めない（その Kickoff では、その補助コマンドを使う機能が使えないだけ）。テストは隣の native-packages.test.mjs。
// 指紋のファイルと、別の名前に作ってから置き換える処理は、swiftc で作る補助コマンド（native-helpers.ts）も使う
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** 作れる Swift のいちばん古いバージョン（trait で依存の部品を外すのに要る） */
export const MIN_SWIFT = [6, 2];

/** 指紋に入れないフォルダ（SwiftPM が作るもの） */
const IGNORED_DIRS = new Set([".build", ".swiftpm"]);

/** swift --version の出力から [major, minor] を読む（読めなければ null） */
export function parseSwiftVersion(text) {
  const match = /Swift version (\d+)\.(\d+)/.exec(text);
  return match ? [Number(match[1]), Number(match[2])] : null;
}

/** version が min 以上か */
export function swiftAtLeast(version, min = MIN_SWIFT) {
  if (version === null) return false;
  return version[0] > min[0] || (version[0] === min[0] && version[1] >= min[1]);
}

/** フォルダの中のファイル（相対パス。並びを決めておく）。SwiftPM が作るフォルダは読まない */
function listFiles(dir, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(path.join(dir, prefix), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = path.join(prefix, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) out.push(...listFiles(dir, rel));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out;
}

/**
 * 補助コマンドの入力の指紋（フォルダの中のファイルの名前と中身・作り方）。buildKey は、中身が同じでも作り直す違い
 * （パッケージは Swift のバージョンの行、swiftc で作るものは対象の CPU と macOS）
 */
export function sourceFingerprint(dir, buildKey) {
  const hash = createHash("sha256");
  hash.update(buildKey);
  for (const rel of listFiles(dir)) {
    hash.update(`\0${rel}\0`);
    hash.update(fs.readFileSync(path.join(dir, rel)));
  }
  return hash.digest("hex");
}

/** 例外から、コマンドの標準エラー（なければ例外の文）を取り出す */
const failureText = (e) => String(e?.stderr || e).trim();

/** 作れなかった補助コマンドと、そのために使えなくなるものを警告する */
const warnLost = (helper, warn, reason) => warn(`補助コマンド ${helper.name} を作れませんでした（${helper.lost}）: ${reason}`);

/**
 * 補助コマンドを output に作る。指紋が前と同じで output があれば作らない（fresh）。make(temporary) が別の名前に実行ファイルを書き、
 * 書けたら output に置き換えて指紋を残す（built）。make が投げたら、古いものと指紋を消して警告する（failed）
 */
export function buildInPlace(helper, { output, cacheDir, fingerprint, warn }, make) {
  // 指紋は out の外に置く（out/native は丸ごとアプリに入るため）
  const stampFile = path.join(cacheDir, `${helper.name}.inputs`);
  if (fs.existsSync(output) && fs.existsSync(stampFile) && fs.readFileSync(stampFile, "utf8") === fingerprint) return "fresh";
  // 動いている補助コマンド（会議の録音は Kickoff の作り直しの間も動き続ける）を同じ場所で上書きしない。別の名前に作ってから置き換える
  const temporary = `${output}.tmp-${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    make(temporary);
    fs.renameSync(temporary, output);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(stampFile, fingerprint);
    return "built";
  } catch (e) {
    // 作れなかった古いものは残さない（入力と合わない補助コマンドを使わせない）
    fs.rmSync(temporary, { force: true });
    fs.rmSync(output, { force: true });
    fs.rmSync(stampFile, { force: true });
    warnLost(helper, warn, failureText(e));
    return "failed";
  }
}

/**
 * パッケージの補助コマンドを 1 つ作る。戻り値は fresh（前のまま）・built・skipped（作れない Mac）・failed。
 * helper: { name, lost }（実行ファイルの product の名前は name と同じ）。options: { root, outDir, cacheDir, run, warn }（run はコマンドを流して標準出力を返す。テストで差し替える）
 */
export function buildPackageHelper(helper, { root, outDir, cacheDir, run, warn }) {
  const dir = path.join(root, "native", helper.name);
  const lost = (reason) => warnLost(helper, warn, reason);
  let versionText;
  try {
    versionText = run("swift", ["--version"]);
  } catch (e) {
    lost(`Swift が見つかりません: ${failureText(e)}`);
    return "skipped";
  }
  if (!swiftAtLeast(parseSwiftVersion(versionText))) {
    lost(`Swift ${MIN_SWIFT.join(".")} より古いため（${versionText.split("\n")[0]}）`);
    return "skipped";
  }
  if (!fs.existsSync(path.join(dir, "Package.resolved"))) {
    lost("依存のバージョンを固定する Package.resolved がありません");
    return "failed";
  }
  const fingerprint = sourceFingerprint(dir, versionText.split("\n")[0]);
  const args = [
    "build",
    "-c",
    "release",
    "--package-path",
    dir,
    // 作業の置き場は out の外（out を消しても、取ってきた依存と途中の結果を使い回す）
    "--scratch-path",
    path.join(cacheDir, helper.name),
    "--product",
    helper.name,
    // Package.resolved のバージョンだけを使う（ない・合わなければ失敗にする）
    "--only-use-versions-from-resolved-file",
    // ビルドは AI の砂場の中からも流れ、入れ子の砂場は作れないため（読むのは自分の Package.swift とバージョンを固定した依存だけ）
    "--disable-sandbox",
  ];
  return buildInPlace(helper, { output: path.join(outDir, helper.name), cacheDir, fingerprint, warn }, (temporary) => {
    run("swift", args);
    const binDir = run("swift", [...args, "--show-bin-path"]).trim();
    fs.copyFileSync(path.join(binDir, helper.name), temporary);
    fs.chmodSync(temporary, 0o755);
  });
}

/** パッケージの補助コマンドをすべて作る（1 つもなければ Swift も呼ばない） */
export function buildPackageHelpers(helpers, options) {
  const run = options.run ?? ((command, args) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
  return helpers.map((helper) => buildPackageHelper(helper, { ...options, run }));
}
