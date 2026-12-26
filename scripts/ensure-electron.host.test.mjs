// Electron の本体をそろえる（ensure-electron.mjs）の本物の部品: install.js の実行・写し・開発版が動いているかの判定・許可・コマンドとしての終わり方。
// electron のパッケージは一時フォルダの小さな偽物で、通信はしない。許可を消す処理だけは偽物を渡す（本物は利用者の開発版の許可を消す）
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { onTestFinished, test } from "vitest";
import { hasDevIdentity } from "./dev-app-identity.mjs";
import { ensureElectron, projectHost } from "./ensure-electron.mjs";
import { DEVELOPMENT_BUNDLE_ID } from "./mac-privacy.mjs";

const mac = process.platform === "darwin";
/** プロセスの一覧を読めるか（砂場の中では読めず、判定はいつも「調べられない」になる） */
const canListProcesses = [0, 1].includes(spawnSync("pgrep", ["-f", "kickoff-no-such-process"], { stdio: "ignore" }).status);
const EXECUTABLE = "Electron.app/Contents/MacOS/Electron";
const SCRIPT = path.join(import.meta.dirname, "ensure-electron.mjs");

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Electron</string>
<key>CFBundleIdentifier</key><string>com.github.Electron</string>
<key>CFBundleName</key><string>Electron</string>
</dict></plist>
`;

/** 取得が成功する install.js: 隣の dist に、配布物の代わりの template を置く */
const installFrom = (template) => `
const fs = require("node:fs");
const path = require("node:path");
if (!fs.existsSync(path.join(__dirname, "checksums.json"))) process.exit(3);
fs.cpSync(${JSON.stringify(template)}, path.join(__dirname, "dist"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "path.txt"), ${JSON.stringify(EXECUTABLE)});
`;

/** 偽の electron を入れたプロジェクト。packageDir はリンクの先（node_modules のリンクをたどって動くことも確かめる） */
function project(install) {
  // 名前の記号は、pgrep の正規表現で字のまま扱われるかを見るため
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "kickoff+electron (1)-")));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const template = path.join(root, "template");
  mkdirSync(path.join(template, "Electron.app", "Contents", "MacOS"), { recursive: true });
  mkdirSync(path.join(template, "Electron.app", "Contents", "Resources"));
  copyFileSync("/usr/bin/true", path.join(template, EXECUTABLE));
  writeFileSync(path.join(template, "Electron.app", "Contents", "Resources", "electron.icns"), "electron");
  writeFileSync(path.join(template, "Electron.app", "Contents", "Info.plist"), PLIST);
  writeFileSync(path.join(template, "version"), "1.2.3");
  const packageDir = path.join(root, "store", "electron");
  mkdirSync(packageDir, { recursive: true });
  mkdirSync(path.join(root, "node_modules"));
  symlinkSync(packageDir, path.join(root, "node_modules", "electron"));
  writeFileSync(path.join(packageDir, "package.json"), JSON.stringify({ version: "1.2.3" }));
  writeFileSync(path.join(packageDir, "checksums.json"), "{}");
  writeFileSync(path.join(packageDir, "install.js"), install ?? installFrom(template));
  return { root, packageDir, template };
}

/** 許可を消す処理の偽物。asked に渡された ID を残す */
function fakeReset({ denied = false } = {}) {
  const asked = [];
  const reset = (ids, onDenied) => {
    asked.push(...ids);
    if (denied) onDenied(ids[0]);
    return ids;
  };
  return { asked, reset };
}

/** 本物の部品のまま、知らせだけを messages にためる */
function quietHost(root, reset) {
  const messages = [];
  const say = (m) => messages.push(m);
  return { host: Object.assign(projectHost(root, reset), { log: say, warn: say }), messages };
}

test.skipIf(!mac || !canListProcesses)("取得から、名前を整えて置くまで、本物の部品で通る。2 回目は何もしない", () => {
  const { root, packageDir } = project();
  const { asked, reset } = fakeReset();
  const { host, messages } = quietHost(root, reset);
  ensureElectron(host);
  assert.equal(hasDevIdentity(path.join(packageDir, "dist", "Electron.app")), true);
  assert.deepEqual(asked, [DEVELOPMENT_BUNDLE_ID]);
  assert.match(messages.join("\n"), /許可を消しました/);
  assert.deepEqual(readdirSync(packageDir).toSorted(), ["checksums.json", "dist", "install.js", "package.json", "path.txt"]);
  messages.length = 0;
  ensureElectron(host);
  assert.deepEqual(messages, []);
});

test.skipIf(!mac)("resetPermissions: 中身が同じなら消さず、変わって断られたら例外", () => {
  const { root, template } = project();
  const { asked, reset } = fakeReset({ denied: true });
  const { host } = quietHost(root, reset);
  const after = path.join(root, "after");
  host.copyDir(template, after);
  host.resetPermissions(template, after);
  assert.deepEqual(asked, []);
  host.applyIdentity(after);
  assert.throws(() => host.resetPermissions(template, after), /許可.*消せませんでした/);
  assert.deepEqual(asked, [DEVELOPMENT_BUNDLE_ID]);
});

test("fetch: install.js が失敗したら例外で、パッケージには何も置かない", () => {
  const { root, packageDir } = project("process.exit(1);");
  const staging = path.join(root, "staging");
  mkdirSync(staging);
  assert.throws(() => projectHost(root).fetch(staging), /取得できませんでした/);
  assert.equal(existsSync(path.join(packageDir, "dist")), false);
});

test.skipIf(!canListProcesses)("running: この本体のプロセスだけを、自分の祖先でも見つける", async () => {
  const { root, packageDir } = project();
  const host = projectHost(root);
  assert.equal(host.running(), "idle");
  const argv0 = path.join(packageDir, "dist", EXECUTABLE);
  // 開発版の代わりに、名前だけがこの本体の node を動かす。標準入力を閉じると終わる
  const app = spawn(process.execPath, ["-e", "process.stdin.resume()"], { argv0, stdio: ["pipe", "ignore", "ignore"] });
  onTestFinished(() => void app.kill());
  assert.equal(host.running(), "running");
  assert.equal(host.isAlive(app.pid), true);
  app.stdin.end();
  await once(app, "close");
  assert.equal(host.running(), "idle");
  assert.equal(host.isAlive(app.pid), false);
  // 開発版の中のターミナルから流したとき
  const code = `import(${JSON.stringify(pathToFileURL(SCRIPT).href)}).then((m) => console.log(m.projectHost(${JSON.stringify(root)}).running()))`;
  assert.equal(spawnSync(process.execPath, ["-e", code], { argv0, encoding: "utf8" }).stdout.trim(), "running");
});

test("isAlive: ほかの利用者のプロセスも、動いているとみなす", () => {
  const { root } = project();
  assert.equal(projectHost(root).isAlive(1), true);
  assert.equal(projectHost(root).isAlive(process.pid), true);
});

test("コマンドとして: 取得できなければ 1 で終わり、--postinstall なら知らせて 0 で終わる", () => {
  const { root } = project("process.exit(1);");
  const scripts = path.join(root, "scripts");
  mkdirSync(scripts);
  // 自分の隣の node_modules を見るので、写して流す
  for (const name of ["ensure-electron.mjs", "dev-app-identity.mjs", "mac-privacy.mjs"]) cpSync(path.join(import.meta.dirname, name), path.join(scripts, name));
  const run = (...args) => spawnSync(process.execPath, [path.join(scripts, "ensure-electron.mjs"), ...args], { encoding: "utf8" });
  const direct = run();
  assert.equal(direct.status, 1);
  assert.match(direct.stderr, /取得できませんでした/);
  const postinstall = run("--postinstall");
  assert.equal(postinstall.status, 0);
  assert.match(postinstall.stderr, /npm install は続けます/);
});
