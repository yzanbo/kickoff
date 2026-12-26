// Electron の本体（node_modules/electron/dist）をそろえ、名前とアイコンを開発版のものにする: node scripts/ensure-electron.mjs
// npm の electron パッケージは本体を取得する install.js だけを持ち、npm install では本体が入らない。electron-vite も electron-builder も取得しないので、
// 起動・組み立ての前（package.json の dev・preview・dist、install-app.mjs、publish.mjs）と postinstall から呼ぶ。
// 取得と署名は途中で止まると壊れるので、一時フォルダで済ませてから入れ替える。途中で止まっても、次に流せばそろう。
// --postinstall: 何があっても知らせだけ出して 0 で終わる（npm install と、後ろに続く git のフックの設定を止めない）
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyDevIdentity, hasDevIdentity, staleDevIds } from "./dev-app-identity.mjs";
import { bundleIdOf, cdhashOf, resetPrivacyPermissions } from "./mac-privacy.mjs";

const STAGING_PREFIX = ".kickoff-staging-";
/** 入れ替える直前に、ほかのプロセスが置いていたときに見直す回数 */
const MAX_ATTEMPTS = 3;

const read = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

/** dir の本体の様子: ready = そろっている / broken = バージョン違い・欠けている / missing = 丸ごとない（見方は electron の install.js の isInstalled と同じ） */
export function bodyStateOf(dir, { version, executable }) {
  if (!existsSync(path.join(dir, "dist"))) return "missing";
  const sameVersion = read(path.join(dir, "dist", "version"))?.trim().replace(/^v/, "") === version;
  return sameVersion && read(path.join(dir, "path.txt")) === executable && existsSync(path.join(dir, "dist", executable)) ? "ready" : "broken";
}

/** pgrep の終了コードから、開発版が動いているか（1 のほかの失敗は、プロセスの一覧を読めない砂場の中など。「いない」とみなすと、動いている本体を差し替えてしまう） */
export const runningStateOf = (status) => (status === 0 ? "running" : status === 1 ? "idle" : "unknown");

/**
 * 進み方: done = 何もしない / fetch = 取得して置く / identity = 名前だけ整える / keep = 名前は整えずに進む / stop = 差し替えられないので止める。
 * 丸ごとないときは、動いていても壊すものがないので置く
 */
export function planOf({ body, hasIdentity, running }) {
  if (body === "missing") return "fetch";
  if (body === "broken") return running === "idle" ? "fetch" : "stop";
  if (hasIdentity) return "done";
  return running === "idle" ? "identity" : "keep";
}

/** 署名を途中で止められた書きかけ（.cstemp）が残っているか。残っていると、写しても、組み立てたあとも、署名し直せない */
function hasHalfSigned(dist) {
  try {
    return readdirSync(dist, { recursive: true }).some((name) => name.endsWith(".cstemp"));
  } catch {
    // ほかのプロセスが入れ替えている間は読めない
    return false;
  }
}

function currentPlan(host) {
  const dist = path.join(host.packageDir, "dist");
  const state = bodyStateOf(host.packageDir, host);
  const hasIdentity = state === "ready" && (!host.branded || host.hasIdentity(dist));
  const body = state === "ready" && !hasIdentity && hasHalfSigned(dist) ? "broken" : state;
  // そろっていれば、プロセスは調べない（起動のたびに流れるので軽くする）
  const running = body === "ready" && hasIdentity ? "idle" : host.running();
  return { plan: planOf({ body, hasIdentity, running }), running };
}

const RUNNING_REASON = { running: "開発版の Kickoff が動いている", unknown: "開発版の Kickoff が動いているか調べられない" };

/** 作ったプロセスがもう動いていない一時フォルダを消す（途中で止められたとき、中によけた古い本体ごと残る） */
function removeLeftovers(host) {
  for (const name of readdirSync(host.packageDir)) {
    if (!name.startsWith(STAGING_PREFIX)) continue;
    const pid = Number.parseInt(name.slice(STAGING_PREFIX.length), 10);
    if (!host.isAlive(pid)) rmSync(path.join(host.packageDir, name), { recursive: true, force: true });
  }
}

const warnUnbranded = (host, e) => host.warn(`開発版の名前とアイコンを整えられませんでした（「Electron」と出ますが、このまま進みます）: ${e.message.split("\n")[0]}`);

/** 写しで名前を整えて返す。失敗したら写しを捨てて null（整えていない本体は残る） */
function identityCopy(host, staging) {
  const copy = path.join(staging, "dist-identity");
  try {
    host.copyDir(path.join(staging, "dist"), copy);
    host.applyIdentity(copy);
    return copy;
  } catch (e) {
    rmSync(copy, { recursive: true, force: true });
    warnUnbranded(host, e);
    return null;
  }
}

/** 古い許可を消せたか。消せないまま整えた本体を置くと、次からは「整っている」と見えて、効かない許可が残り続ける */
function clearedPermissions(host, before, after) {
  try {
    host.resetPermissions(before, after);
    return true;
  } catch (e) {
    host.warn(`${e.message}。名前とアイコンは整えずに進みます（macOS のターミナルから起動すると整います）`);
    return false;
  }
}

/** 用意した本体（next）と入れ替える。ほかのプロセスが先に置いていたら false（呼ぶ側が見直す） */
function swap(host, staging, next) {
  const dist = path.join(host.packageDir, "dist");
  const old = path.join(staging, "dist-old");
  let hadOld = true;
  try {
    renameSync(dist, old);
  } catch (e) {
    // もともとないか、ほかのプロセスがよけた所。あるかを先に見ると、見た直後によけられて落ちる
    if (e.code !== "ENOENT") throw e;
    hadOld = false;
  }
  try {
    host.rename(next, dist);
  } catch (e) {
    if (existsSync(dist)) return false;
    if (hadOld) renameSync(old, dist);
    throw e;
  }
  // 最後に書く（path.txt だけが先にあると、本体のない所を指す）
  const pathFile = path.join(host.packageDir, "path.txt");
  if (read(pathFile) !== host.executable) writeFileSync(pathFile, host.executable);
  return true;
}

/** 1 回分。終わったら true、ほかのプロセスが先に変えていて見直しが要るなら false */
function attempt(host, { plan, running }) {
  const dist = path.join(host.packageDir, "dist");
  const staging = mkdtempSync(path.join(host.packageDir, `${STAGING_PREFIX}${process.pid}-`));
  try {
    if (plan === "fetch") {
      host.log(`Electron ${host.version} の本体を取得します（手元に控えがなければ約 120 MB を通信します）`);
      host.fetch(staging);
      if (bodyStateOf(staging, host) !== "ready") throw new Error("取得は終わりましたが、本体がそろっていません");
    } else {
      host.copyDir(dist, path.join(staging, "dist"));
    }
    const branded = host.branded ? identityCopy(host, staging) : null;
    if (branded === null && plan === "identity") return true;
    // 取得と署名の間に、ほかのプロセスがそろえた・開発版が起動したかもしれない
    if (currentPlan(host).plan !== plan) return false;
    // 許可は入れ替える前に消す（あとにすると、間で止まったときに残り続ける）
    const applied = branded !== null && clearedPermissions(host, dist, branded);
    if (!applied && plan === "identity") return true;
    if (!swap(host, staging, applied ? branded : path.join(staging, "dist"))) return false;
    if (applied) host.log("開発版の Electron.app を「Kickoff Dev」の名前とアイコンにしました");
    if (running === "running") host.log("Electron の本体を置き直しました。動いている開発版の Kickoff は、終了して開き直してください");
    return true;
  } catch (e) {
    // 写す・取得する間に、ほかのプロセスが入れ替えた
    if (currentPlan(host).plan !== plan) return false;
    if (plan === "fetch") throw e;
    warnUnbranded(host, e);
    return true;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

/** 本体をそろえる。そろえられなければ例外（message は利用者に見せる文）。名前を整えられないだけなら、知らせて進む */
export function ensureElectron(host = projectHost()) {
  removeLeftovers(host);
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const current = currentPlan(host);
    if (current.plan === "done") return;
    if (current.plan === "keep") {
      host.warn(`${RUNNING_REASON[current.running]}ので、名前とアイコンは整えずに進みます（終了したあとに起動すると整います）`);
      return;
    }
    if (current.plan === "stop") {
      throw new Error(`Electron の本体が古いか欠けていますが、${RUNNING_REASON[current.running]}ので差し替えられません。開発版を終了してから、macOS のターミナルでもう一度実行してください`);
    }
    if (attempt(host, current)) return;
  }
  throw new Error("Electron の本体を、ほかのコマンドが同時に入れ替えています。終わってから、もう一度実行してください");
}

const EXECUTABLES = { darwin: "Electron.app/Contents/MacOS/Electron", win32: "electron.exe" };

/** 本物の electron パッケージとプロセスを使う組。root はリポジトリの一番上。reset は許可を消す処理（テストでは偽物を渡す） */
export function projectHost(root = path.join(import.meta.dirname, ".."), reset = resetPrivacyPermissions) {
  const linked = path.join(root, "node_modules", "electron");
  const manifest = read(path.join(linked, "package.json"));
  if (manifest === null) throw new Error("electron のパッケージが入っていません。npm install を実行してください");
  // 開発版のプロセスはリンクをたどった先のパスで動くので、そろえておく
  const packageDir = realpathSync(linked);
  const mac = process.platform === "darwin";
  const app = (dist) => path.join(dist, "Electron.app");
  return {
    packageDir,
    version: JSON.parse(manifest).version,
    executable: EXECUTABLES[process.platform] ?? "electron",
    log: (message) => console.log(message),
    warn: (message) => console.warn(message),
    rename: renameSync,
    /** install.js は自分の隣の dist に展開するので、写したものを一時フォルダで流す（エラーは原文のまま出る） */
    fetch(staging) {
      for (const name of ["install.js", "package.json", "checksums.json"]) copyFileSync(path.join(packageDir, name), path.join(staging, name));
      const { status } = spawnSync(process.execPath, [path.join(staging, "install.js")], { stdio: "inherit" });
      if (status !== 0) throw new Error("Electron の本体を取得できませんでした。通信を確かめて、macOS のターミナルでもう一度実行してください");
    },
    // -c は APFS の複製（中身を共有するので、速く、容量もほぼ増えない）。リンクはリンクのまま写す
    copyDir: (from, to) => execFileSync("cp", [...(mac ? ["-c"] : []), "-R", from, to], { stdio: ["ignore", "ignore", "pipe"] }),
    /** 名前とアイコンを整えるか（.app の形をしているのは macOS だけ） */
    branded: mac,
    hasIdentity: (dist) => hasDevIdentity(app(dist)),
    applyIdentity: (dist) => applyDevIdentity(app(dist)),
    resetPermissions(before, after) {
      if (cdhashOf(app(before)) === cdhashOf(app(after))) return;
      const cleared = reset(staleDevIds(bundleIdOf(app(before))), () => {
        throw new Error("開発版の古い許可（アクセシビリティ・画面収録）を消せませんでした");
      });
      if (cleared.length > 0) this.log("開発版のアクセシビリティ・画面収録の許可を消しました（次に使うときに macOS が聞き直します）");
    },
    /** この作業場所の本体で動いているプロセス（Helper も）。-a がないと、開発版のターミナルから流したとき、祖先のその開発版を見落とす */
    running() {
      const pattern = `^${path.join(packageDir, "dist").replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}/`;
      return runningStateOf(spawnSync("pgrep", ["-a", "-f", pattern], { stdio: "ignore" }).status);
    },
    isAlive(pid) {
      try {
        process.kill(pid, 0);
        return true;
      } catch (e) {
        return e.code === "EPERM";
      }
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const postinstall = process.argv.includes("--postinstall");
  try {
    ensureElectron();
  } catch (e) {
    console.error(e.message);
    if (!postinstall) process.exit(1);
    console.error("npm install は続けます。本体は、開発版の起動か製品版の組み立てのときに、もう一度そろえます");
  }
}
