import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "../src/foundation/core/testing/tempDir.ts";
import { until } from "../src/foundation/core/testing/until.ts";
import {
  devTransformCache,
  entryPath,
  environmentFingerprint,
  packageVersion,
  parseEntry,
  pruneCache,
  serializeEntry,
  shouldPrune,
  stableStringify,
  staleEntries,
  transformKey,
} from "./dev-transform-cache.mjs";

const DAY = 24 * 60 * 60 * 1000;

test("設定は書き順によらず同じ文字列になる（指紋が書き方で変わらない）", () => {
  assert.equal(stableStringify({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } }), stableStringify({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
  assert.notEqual(stableStringify({ a: [1, 2] }), stableStringify({ a: [2, 1] }));
  assert.equal(
    environmentFingerprint({ versions: { x: "1.0.0", y: null }, config: { k: 1 } }),
    environmentFingerprint({ config: { k: 1 }, versions: { y: null, x: "1.0.0" } }),
  );
});

test("指紋は入力・id・種類・環境・版と設定のどれが変わっても変わる", () => {
  const base = { fingerprint: environmentFingerprint({ versions: { c: "1.0.0" }, config: {} }), environment: "client", id: "/repo/a.tsx", moduleType: "tsx", code: "x" };
  const key = transformKey(base);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(transformKey({ ...base }), key);
  for (const change of [
    { code: "y" },
    { id: "/other-worktree/a.tsx" },
    { moduleType: "ts" },
    { environment: "ssr" },
    { fingerprint: environmentFingerprint({ versions: { c: "1.0.1" }, config: {} }) },
    { fingerprint: environmentFingerprint({ versions: { c: "1.0.0" }, config: { target: "19" } }) },
  ]) {
    assert.notEqual(transformKey({ ...base, ...change }), key, JSON.stringify(change));
  }
  // 区切りがあるので、境目をずらしただけの入力は別の指紋になる
  assert.notEqual(transformKey({ ...base, id: "/a", code: "bc" }), transformKey({ ...base, id: "/ab", code: "c" }));
});

test("保存の場所は指紋の頭 2 文字のフォルダに分ける", () => {
  assert.equal(entryPath("/cache", "abcdef"), path.join("/cache", "ab", "cdef.json"));
});

test("保存は読み戻せる。変換しなかった結果も覚え、壊れた・形の違う保存は null（変換し直す）", () => {
  const map = { version: 3, mappings: "AAAA", sources: ["a.tsx"] };
  assert.deepEqual(parseEntry(serializeEntry({ code: "out", map })), { code: "out", map });
  assert.deepEqual(parseEntry(serializeEntry({ code: "out" })), { code: "out", map: null });
  assert.deepEqual(parseEntry(serializeEntry(undefined)), { code: null, map: null });
  assert.equal(parseEntry(""), null);
  assert.equal(parseEntry('{"v":1,"code":"ou'), null);
  assert.equal(parseEntry("null"), null);
  assert.equal(parseEntry(JSON.stringify({ v: 999, code: "out", map: null })), null);
  assert.equal(parseEntry(JSON.stringify({ v: 1, code: 3, map: null })), null);
  assert.equal(parseEntry(JSON.stringify({ v: 1, code: "out", map: "x" })), null);
});

test("片付けは、使わずに日がたったものと、上限を超えた分を使っていない順に選ぶ", () => {
  const now = 100 * DAY;
  const e = (p, daysAgo, size = 10) => ({ path: p, mtimeMs: now - daysAgo * DAY, size });
  assert.deepEqual(staleEntries([e("new", 1), e("old", 15), e("edge", 14)], now, { maxAgeMs: 14 * DAY, maxBytes: 1000 }), ["old"]);
  assert.deepEqual(staleEntries([e("a", 1), e("b", 3), e("c", 2), e("d", 0)], now, { maxAgeMs: 14 * DAY, maxBytes: 25 }), ["b", "c"]);
  assert.deepEqual(staleEntries([], now), []);
});

test("片付けは 1 日に 1 回まで", () => {
  assert.equal(shouldPrune(null, 10 * DAY), true);
  assert.equal(shouldPrune(9.5 * DAY, 10 * DAY), false);
  assert.equal(shouldPrune(9 * DAY, 10 * DAY), true);
});

test("パッケージの版は上のフォルダの node_modules へたどって読む。なければ null", () => {
  const root = tempDir();
  mkdirSync(path.join(root, "node_modules", "@scope", "pkg"), { recursive: true });
  writeFileSync(path.join(root, "node_modules", "@scope", "pkg", "package.json"), JSON.stringify({ version: "2.3.4" }));
  const deep = path.join(root, "src", "app");
  mkdirSync(deep, { recursive: true });
  assert.equal(packageVersion("@scope/pkg", deep), "2.3.4");
  assert.equal(packageVersion("kickoff-test-missing-package", deep), null);
});

test("古い保存と書きかけの残りを消し、1 日のあいだは数え直さない", async () => {
  const dir = tempDir();
  const now = Date.now();
  const write = (rel, daysAgo) => {
    const file = path.join(dir, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "{}");
    const t = new Date(now - daysAgo * DAY);
    utimesSync(file, t, t);
    return file;
  };
  const fresh = write("ab/fresh.json", 1);
  const old = write("ab/old.json", 30);
  const tmp = write("cd/x.json.1.ff.tmp", 30);
  assert.equal(await pruneCache(dir, now), 2);
  assert.deepEqual([existsSync(fresh), existsSync(old), existsSync(tmp)], [true, false, false]);
  write("ab/old2.json", 30);
  assert.equal(await pruneCache(dir, now + 60_000), 0);
  assert.equal(await pruneCache(dir, now + DAY), 1);
});

/** @rolldown/plugin-babel と同じ形（configResolved で transform.filter を差し替える）の偽物。呼ばれた回数を数える */
function fakeBabel(transform = "object") {
  const calls = [];
  const handler = async (code, id) => {
    calls.push(id);
    if (code === "throw") throw new Error("BabelError");
    return code.includes("skip") ? undefined : { code: `compiled(${code})`, map: { version: 3, mappings: "", sources: [id] } };
  };
  const plugin = { name: "fake-babel", transform: transform === "object" ? { filter: undefined, handler } : handler };
  return { plugin, calls };
}

async function serve(fake, dir) {
  const [plugin, companion] = await devTransformCache(Promise.resolve(fake.plugin), { packages: [], config: { k: 1 }, dir });
  companion.configResolved({ root: dir, cacheDir: dir, logger: { warn() {} } });
  const run = (code, id = "/repo/a.tsx") => {
    const handler = typeof plugin.transform === "function" ? plugin.transform : plugin.transform.handler;
    return handler.call({ environment: { name: "client" } }, code, id, { moduleType: "tsx" });
  };
  return { plugin, companion, run };
}

const entryFiles = (dir) => readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".json"));

test("開発のときは、同じ入力の 2 回目から保存を返し、babel を呼ばない（filter は元のオブジェクトのまま）", async () => {
  const dir = tempDir();
  const fake = fakeBabel();
  const hook = fake.plugin.transform;
  const { plugin, companion, run } = await serve(fake, dir);
  assert.equal(plugin.transform, hook);
  assert.equal(companion.apply, "serve");
  hook.filter = { code: /x/ };
  assert.deepEqual(plugin.transform.filter, { code: /x/ });

  const first = await run("a");
  assert.equal(first.code, "compiled(a)");
  await until(() => entryFiles(dir).length === 1);
  assert.deepEqual(await run("a"), first);
  assert.deepEqual(fake.calls, ["/repo/a.tsx"]);

  // 書き換えたら変換し直す。変換しなかった結果も覚える
  assert.equal((await run("b")).code, "compiled(b)");
  assert.equal(await run("skip"), undefined);
  await until(() => entryFiles(dir).length === 3);
  assert.equal(await run("skip"), undefined);
  assert.deepEqual(fake.calls, ["/repo/a.tsx", "/repo/a.tsx", "/repo/a.tsx"]);
});

test("壊れた保存は変換し直して書き直す。babel の失敗は保存しない", async () => {
  const dir = tempDir();
  const fake = fakeBabel();
  const { run } = await serve(fake, dir);
  await run("a");
  await until(() => entryFiles(dir).length === 1);
  const file = path.join(dir, String(entryFiles(dir)[0]));
  writeFileSync(file, '{"v":1,"co');
  assert.equal((await run("a")).code, "compiled(a)");
  assert.equal(fake.calls.length, 2);
  await until(() => parseEntry(readFileSync(file, "utf8")) !== null);

  await assert.rejects(() => run("throw"), /BabelError/);
  assert.equal(entryFiles(dir).length, 1);
});

test("build のとき（付き添いが動かない）は保存を使わず毎回 babel を呼ぶ。関数の形の transform も包む", async () => {
  const dir = tempDir();
  const fake = fakeBabel("function");
  const [plugin] = await devTransformCache(fake.plugin, { packages: [], config: {}, dir });
  assert.equal(typeof plugin.transform, "function");
  await plugin.transform.call({}, "a", "/repo/a.tsx", {});
  await plugin.transform.call({}, "a", "/repo/a.tsx", {});
  assert.equal(fake.calls.length, 2);
  assert.equal(existsSync(dir) ? entryFiles(dir).length : 0, 0);
});
