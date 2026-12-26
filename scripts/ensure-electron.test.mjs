// Electron の本体をそろえる（ensure-electron.mjs）: 一時フォルダの偽の electron パッケージで、取得・名前・入れ替え・止まり方を確かめる。
// 名前を整える処理・許可を消す処理・動いているかの判定は偽物（本物は利用者の開発版の許可を消す）
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { bodyStateOf, ensureElectron, planOf, projectHost, runningStateOf } from "./ensure-electron.mjs";

const EXECUTABLE = "Electron.app/Contents/MacOS/Electron";
const VERSION = "45.2.1";

function writeBody(dir, { version = VERSION, name = "Electron" } = {}) {
  const dist = path.join(dir, "dist");
  mkdirSync(path.dirname(path.join(dist, EXECUTABLE)), { recursive: true });
  writeFileSync(path.join(dist, EXECUTABLE), "bin");
  writeFileSync(path.join(dist, "version"), version);
  writeFileSync(path.join(dist, "name"), name);
  writeFileSync(path.join(dir, "path.txt"), EXECUTABLE);
}

/** 偽の組。body は始めの本体（null なら、ない）。calls に、した順を残す */
function fakeHost({ body = null, ...overrides } = {}) {
  const packageDir = mkdtempSync(path.join(os.tmpdir(), "kickoff-electron-"));
  onTestFinished(() => rmSync(packageDir, { recursive: true, force: true }));
  if (body) writeBody(packageDir, body);
  const calls = [];
  const messages = [];
  const nameOf = (dist) => readFileSync(path.join(dist, "name"), "utf8");
  const host = {
    packageDir,
    version: VERSION,
    executable: EXECUTABLE,
    branded: true,
    log: (m) => messages.push(m),
    warn: (m) => messages.push(m),
    rename: (from, to) => {
      calls.push("place");
      renameSync(from, to);
    },
    fetch: (staging) => {
      calls.push("fetch");
      writeBody(staging);
    },
    copyDir: (from, to) => cpSync(from, to, { recursive: true }),
    hasIdentity: (dist) => nameOf(dist) === "Kickoff Dev",
    applyIdentity: (dist) => {
      calls.push("identity");
      writeFileSync(path.join(dist, "name"), "Kickoff Dev");
    },
    resetPermissions: () => calls.push("reset"),
    running: () => "idle",
    isAlive: (pid) => pid === process.pid,
    ...overrides,
  };
  return { host, calls, messages, name: () => nameOf(path.join(packageDir, "dist")), stagings: () => readdirSync(packageDir).filter((n) => n.startsWith(".kickoff-staging-")) };
}

const DEV = { name: "Kickoff Dev" };
const OLD = { version: "44.0.0", name: "Kickoff Dev" };

test("bodyStateOf: 丸ごとない・バージョン違い・path.txt がない・実行ファイルがない・そろっている", () => {
  const { host } = fakeHost();
  const dir = host.packageDir;
  assert.equal(bodyStateOf(dir, host), "missing");
  writeBody(dir, { version: "44.0.0" });
  assert.equal(bodyStateOf(dir, host), "broken");
  writeBody(dir, { version: `v${VERSION}` });
  assert.equal(bodyStateOf(dir, host), "ready");
  rmSync(path.join(dir, "path.txt"));
  assert.equal(bodyStateOf(dir, host), "broken");
  writeBody(dir);
  rmSync(path.join(dir, "dist", EXECUTABLE));
  assert.equal(bodyStateOf(dir, host), "broken");
});

test("planOf: 本体の様子と、開発版が動いているかの 9 通り。整っていれば何もしない", () => {
  const plans = (body) => ["idle", "running", "unknown"].map((running) => planOf({ body, hasIdentity: false, running }));
  assert.deepEqual(plans("missing"), ["fetch", "fetch", "fetch"]);
  assert.deepEqual(plans("broken"), ["fetch", "stop", "stop"]);
  assert.deepEqual(plans("ready"), ["identity", "keep", "keep"]);
  assert.equal(planOf({ body: "ready", hasIdentity: true, running: "running" }), "done");
});

test("runningStateOf: pgrep の 0 は動いている・1 はいない・ほかは調べられない", () => {
  assert.deepEqual([0, 1, 2, 3, null].map(runningStateOf), ["running", "idle", "unknown", "unknown", "unknown"]);
});

test("そろっていて名前も整っていれば何もせず、プロセスも調べない", () => {
  const { host, calls, messages } = fakeHost({
    body: DEV,
    running: () => assert.fail("調べない"),
  });
  ensureElectron(host);
  assert.deepEqual([calls, messages], [[], []]);
});

test("本体がなければ取得し、名前を整え、許可を消してから置く", () => {
  const { host, calls, name, stagings } = fakeHost();
  ensureElectron(host);
  assert.deepEqual(calls, ["fetch", "identity", "reset", "place"]);
  assert.equal(bodyStateOf(host.packageDir, host), "ready");
  assert.equal(name(), "Kickoff Dev");
  assert.deepEqual(stagings(), []);
});

test("本体がなければ、開発版が動いていても置き、開き直すよう知らせる", () => {
  const { host, messages, name } = fakeHost({ running: () => "running" });
  ensureElectron(host);
  assert.equal(name(), "Kickoff Dev");
  assert.match(messages.join("\n"), /終了して開き直してください/);
});

test("古い本体は、前のファイルを混ぜずに差し替える", () => {
  const { host } = fakeHost({ body: OLD });
  writeFileSync(path.join(host.packageDir, "dist", "old-only"), "x");
  ensureElectron(host);
  assert.equal(bodyStateOf(host.packageDir, host), "ready");
  assert.equal(existsSync(path.join(host.packageDir, "dist", "old-only")), false);
});

test("古い本体は、開発版が動いている・調べられないなら、触らずに止める", () => {
  for (const running of ["running", "unknown"]) {
    const { host, calls } = fakeHost({ body: OLD, running: () => running });
    assert.throws(() => ensureElectron(host), /差し替えられません/);
    assert.deepEqual(calls, []);
    assert.equal(bodyStateOf(host.packageDir, host), "broken");
  }
});

test("名前だけなら取得せずに整える。開発版が動いている・調べられないなら、知らせて進む", () => {
  const idle = fakeHost({ body: {} });
  ensureElectron(idle.host);
  assert.deepEqual(idle.calls, ["identity", "reset", "place"]);
  assert.equal(idle.name(), "Kickoff Dev");
  for (const running of ["running", "unknown"]) {
    const { host, calls, messages, name } = fakeHost({ body: {}, running: () => running });
    ensureElectron(host);
    assert.deepEqual(calls, []);
    assert.equal(name(), "Electron");
    assert.match(messages.join("\n"), /整えずに進みます/);
  }
});

test("取得の失敗・終わったのにそろっていないときは、前の本体と置き場を変えずに例外", () => {
  const failed = fakeHost({
    body: OLD,
    fetch: () => {
      throw new Error("取得できませんでした");
    },
  });
  assert.throws(() => ensureElectron(failed.host), /取得できませんでした/);
  assert.equal(failed.name(), "Kickoff Dev");
  assert.deepEqual(failed.stagings(), []);
  const empty = fakeHost({ fetch: () => undefined });
  assert.throws(() => ensureElectron(empty.host), /そろっていません/);
  assert.equal(existsSync(path.join(empty.host.packageDir, "dist")), false);
});

test("名前を整えるのに失敗しても進む。取得した本体は整えないまま置き、許可は消さない", () => {
  const applyIdentity = (dist) => {
    writeFileSync(path.join(dist, "name"), "途中");
    throw new Error("codesign");
  };
  const fetched = fakeHost({ applyIdentity });
  ensureElectron(fetched.host);
  assert.equal(fetched.name(), "Electron");
  assert.deepEqual(fetched.calls, ["fetch", "place"]);
  assert.match(fetched.messages.join("\n"), /整えられませんでした.*codesign/);
  const nameOnly = fakeHost({ body: {}, applyIdentity });
  ensureElectron(nameOnly.host);
  assert.equal(nameOnly.name(), "Electron");
  assert.deepEqual(nameOnly.calls, []);
});

test("古い許可を消せなければ、整えた本体を置かない（次に消せるときに整う）", () => {
  const resetPermissions = () => {
    throw new Error("消せませんでした");
  };
  const fetched = fakeHost({ resetPermissions });
  ensureElectron(fetched.host);
  assert.equal(bodyStateOf(fetched.host.packageDir, fetched.host), "ready");
  assert.equal(fetched.name(), "Electron");
  assert.match(fetched.messages.join("\n"), /消せませんでした。名前とアイコンは整えずに進みます/);
  const nameOnly = fakeHost({ body: {}, resetPermissions });
  ensureElectron(nameOnly.host);
  assert.equal(nameOnly.name(), "Electron");
  assert.deepEqual(nameOnly.calls, ["identity"]);
});

test("macOS のほかでは名前を整えない", () => {
  const { host, calls } = fakeHost({ branded: false });
  ensureElectron(host);
  assert.deepEqual(calls, ["fetch", "place"]);
  ensureElectron(host);
  assert.deepEqual(calls, ["fetch", "place"]);
});

test("用意している間に、ほかがそろえていたら自分の分を捨てる（許可も消さない）", () => {
  const { host, calls, stagings } = fakeHost();
  host.applyIdentity = () => writeBody(host.packageDir, DEV);
  ensureElectron(host);
  assert.deepEqual(calls, ["fetch"]);
  assert.deepEqual(stagings(), []);
});

test("用意している間に開発版が起動したら、古い本体を差し替えずに止める", () => {
  let state = "idle";
  const { host } = fakeHost({ body: OLD, running: () => state });
  host.applyIdentity = () => {
    state = "running";
  };
  assert.throws(() => ensureElectron(host), /差し替えられません/);
  assert.equal(bodyStateOf(host.packageDir, host), "broken");
});

test("写している・よける間に、ほかが入れ替えても落ちない", () => {
  // 写している間に、ほかが整えて置いた
  const copying = fakeHost({ body: {} });
  copying.host.copyDir = () => {
    writeBody(copying.host.packageDir, DEV);
    throw new Error("cp");
  };
  ensureElectron(copying.host);
  assert.equal(copying.name(), "Kickoff Dev");
  assert.deepEqual(copying.messages, []);
  // よける直前に、ほかがよけた。空いた所へ、そのまま置く
  const moving = fakeHost({ body: {}, resetPermissions: (before) => rmSync(before, { recursive: true }) });
  ensureElectron(moving.host);
  assert.deepEqual(moving.calls, ["identity", "place"]);
  assert.equal(moving.name(), "Kickoff Dev");
  assert.deepEqual(moving.messages.length, 1);
});

test("写せないだけなら、取得せずに知らせて進む", () => {
  const { host, calls, messages, name } = fakeHost({
    body: {},
    copyDir: () => {
      throw new Error("No space left\n詳しい行");
    },
  });
  ensureElectron(host);
  assert.equal(name(), "Electron");
  assert.deepEqual(calls, []);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /整えられませんでした.*No space left$/);
});

test("取得に失敗しても、その間にほかがそろえていれば進む", () => {
  const { host, name } = fakeHost();
  host.fetch = () => {
    writeBody(host.packageDir, DEV);
    throw new Error("取得できませんでした");
  };
  ensureElectron(host);
  assert.equal(name(), "Kickoff Dev");
});

test("署名の書きかけ（.cstemp）が残った本体は、取り直す", () => {
  const { host, calls, name } = fakeHost({ body: {} });
  const rest = path.join(host.packageDir, "dist", "Electron.app", "Contents", "Electron Framework.cstemp");
  writeFileSync(rest, "x");
  ensureElectron(host);
  assert.deepEqual(calls, ["fetch", "identity", "reset", "place"]);
  assert.equal(name(), "Kickoff Dev");
  assert.equal(existsSync(rest), false);
});

test("置く直前にほかが置いたら見直し、置けないだけなら古い本体を戻して例外", () => {
  const other = fakeHost();
  other.host.rename = () => {
    writeBody(other.host.packageDir, DEV);
    throw new Error("ENOTEMPTY");
  };
  ensureElectron(other.host);
  assert.equal(other.name(), "Kickoff Dev");
  const denied = fakeHost({
    body: OLD,
    rename: () => {
      throw new Error("EACCES");
    },
  });
  assert.throws(() => ensureElectron(denied.host), /EACCES/);
  assert.equal(readFileSync(path.join(denied.host.packageDir, "dist", "version"), "utf8"), "44.0.0");
});

test("古い本体をよけた直後に止まっても次でそろい、動いているプロセスの一時フォルダは残す", () => {
  const { host, stagings } = fakeHost();
  const stopped = path.join(host.packageDir, ".kickoff-staging-1-stopped");
  const alive = `.kickoff-staging-${process.pid}-other`;
  mkdirSync(path.join(stopped, "dist-old"), { recursive: true });
  mkdirSync(path.join(host.packageDir, alive));
  ensureElectron(host);
  assert.equal(bodyStateOf(host.packageDir, host), "ready");
  assert.deepEqual(stagings(), [alive]);
});

test("electron のパッケージがなければ、npm install を案内する", () => {
  assert.throws(() => projectHost("/nonexistent"), /npm install を実行してください/);
});
