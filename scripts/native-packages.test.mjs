import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "../src/foundation/core/testing/tempDir.ts";
import { buildPackageHelper, buildPackageHelpers, sourceFingerprint, parseSwiftVersion, swiftAtLeast } from "./native-packages.mjs";

const SWIFT_62 = "swift-driver version: 1.127 Apple Swift version 6.2.1 (swiftlang-6.2.1.4.8 clang-1700.4.4.1)\nTarget: arm64-apple-macosx15.0";
const SWIFT_61 = "Apple Swift version 6.1 (swiftlang-6.1.0.110.21 clang-1700.0.13.3)\nTarget: arm64-apple-macosx15.0";

test("swift --version の出力からバージョンを読み、6.2 以上かを見る", () => {
  assert.deepEqual(parseSwiftVersion(SWIFT_62), [6, 2]);
  assert.deepEqual(parseSwiftVersion("Swift version 6.4.2 (swift-6.4.2-RELEASE)"), [6, 4]);
  assert.equal(parseSwiftVersion("command not found"), null);
  assert.equal(swiftAtLeast([6, 2]), true);
  assert.equal(swiftAtLeast([7, 0]), true);
  assert.equal(swiftAtLeast([6, 1]), false);
  assert.equal(swiftAtLeast([5, 10]), false);
  assert.equal(swiftAtLeast(null), false);
});

/** 偽のパッケージ（native/<name> と Package.resolved）を置いた根 */
function fakeRoot({ resolved = true } = {}) {
  const root = tempDir();
  const dir = path.join(root, "native", "kickoff-fake");
  mkdirSync(path.join(dir, "Sources", "main"), { recursive: true });
  writeFileSync(path.join(dir, "Package.swift"), "// swift-tools-version: 6.2\n");
  writeFileSync(path.join(dir, "Sources", "main", "main.swift"), 'print("x")\n');
  if (resolved) writeFileSync(path.join(dir, "Package.resolved"), '{"pins":[]}\n');
  return { root, dir };
}

/** 偽の swift（流した引数を残し、build のたびに bin に実行ファイルを置く） */
function fakeSwift(root, version = SWIFT_62) {
  const calls = [];
  const bin = path.join(root, "bin");
  const run = (command, args) => {
    calls.push([command, ...args].join(" "));
    if (args[0] === "--version") return version;
    if (args.includes("--show-bin-path")) return `${bin}\n`;
    mkdirSync(bin, { recursive: true });
    writeFileSync(path.join(bin, "fake"), `built ${calls.length}`);
    return "";
  };
  return { calls, run };
}

const helper = { name: "kickoff-fake", product: "fake", traits: ["Diarizer"], lost: "試しの機能は使えません" };

test("パッケージの補助コマンドが 1 つもなければ、Swift を呼ばずに何もしない", () => {
  const root = tempDir();
  const { calls, run } = fakeSwift(root);
  const warnings = [];
  assert.deepEqual(buildPackageHelpers([], { root, outDir: path.join(root, "out"), cacheDir: path.join(root, "cache"), run, warn: (m) => warnings.push(m) }), []);
  assert.deepEqual(calls, []);
  assert.deepEqual(warnings, []);
  assert.equal(existsSync(path.join(root, "out")), false);
});

test("作って out に置き、入力が変わらなければ作り直さず、Package.resolved が変わったら作り直す", () => {
  const { root, dir } = fakeRoot();
  const { calls, run } = fakeSwift(root);
  const options = { root, outDir: path.join(root, "out"), cacheDir: path.join(root, "cache"), run, warn: (m) => assert.fail(m) };
  assert.equal(buildPackageHelper(helper, options), "built");
  assert.equal(readFileSync(path.join(root, "out", "kickoff-fake"), "utf8"), "built 2");
  const build = calls.find((c) => c.startsWith("swift build") && !c.includes("--show-bin-path")) ?? "";
  for (const part of ["--product fake", "--only-use-versions-from-resolved-file", "--traits Diarizer", `--scratch-path ${path.join(root, "cache", "kickoff-fake")}`]) assert.ok(build.includes(part), part);
  // SwiftPM が作るフォルダは入力に数えない
  mkdirSync(path.join(dir, ".build"), { recursive: true });
  writeFileSync(path.join(dir, ".build", "x"), "y");
  const before = calls.length;
  assert.equal(buildPackageHelper(helper, options), "fresh");
  assert.deepEqual(calls.slice(before), ["swift --version"]);
  writeFileSync(path.join(dir, "Package.resolved"), '{"pins":[{"identity":"fluidaudio"}]}\n');
  assert.equal(buildPackageHelper(helper, options), "built");
});

test("指紋は中身・trait・Swift のバージョンで変わる", () => {
  const { dir } = fakeRoot();
  const base = sourceFingerprint(dir, { traits: ["A", "B"], swift: "6.2" });
  assert.equal(sourceFingerprint(dir, { traits: ["B", "A"], swift: "6.2" }), base);
  assert.notEqual(sourceFingerprint(dir, { traits: ["A"], swift: "6.2" }), base);
  assert.notEqual(sourceFingerprint(dir, { traits: ["A", "B"], swift: "6.3" }), base);
  writeFileSync(path.join(dir, "Sources", "main", "main.swift"), 'print("z")\n');
  assert.notEqual(sourceFingerprint(dir, { traits: ["A", "B"], swift: "6.2" }), base);
});

test("Swift 6.2 より古い・Package.resolved がない・作れないときは、警告してビルドを止めない", () => {
  const old = fakeRoot();
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const oldSwift = fakeSwift(old.root, SWIFT_61);
  assert.equal(buildPackageHelper(helper, { root: old.root, outDir: path.join(old.root, "out"), cacheDir: path.join(old.root, "cache"), run: oldSwift.run, warn }), "skipped");
  assert.deepEqual(oldSwift.calls, ["swift --version"]);
  assert.match(warnings[0], /kickoff-fake.*試しの機能は使えません.*6\.2 より古い/);

  const unpinned = fakeRoot({ resolved: false });
  assert.equal(buildPackageHelper(helper, { root: unpinned.root, outDir: path.join(unpinned.root, "out"), cacheDir: path.join(unpinned.root, "cache"), run: fakeSwift(unpinned.root).run, warn }), "failed");
  assert.match(warnings[1], /Package\.resolved/);

  const broken = fakeRoot();
  const out = path.join(broken.root, "out");
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, "kickoff-fake"), "old");
  const run = (command, args) => {
    if (args[0] === "--version") return SWIFT_62;
    throw Object.assign(new Error("x"), { stderr: "error: no such module 'FluidAudio'" });
  };
  assert.equal(buildPackageHelper(helper, { root: broken.root, outDir: out, cacheDir: path.join(broken.root, "cache"), run, warn }), "failed");
  assert.match(warnings[2], /no such module/);
  // 作れなかった古いものは残さない（入力と合わない補助コマンドを使わせない）
  assert.equal(existsSync(path.join(out, "kickoff-fake")), false);
});
