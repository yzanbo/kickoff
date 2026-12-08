// 開発版の変換の保存（electron.vite.config.ts の画面の babel の工程＝React Compiler を包む）。
// Vite の開発サーバーは変換の結果をメモリにしか持たないので、npm run dev のたびに画面の約 2,000 ファイルを React Compiler にかけ直し、
// ウィンドウが出てから描くまで 10 秒あまり待つ。そこで、変換の入力と設定から作った指紋をラベルにして結果をディスクに置き、同じ入力ならそれを返す。
// 働くのは開発サーバー（serve）のときだけ。npm run build は毎回変換する（製品版の中身と React Compiler の報告に保存を混ぜないため）。
// 保存は消しても困らない（次の起動が 1 回だけ遅くなる）。テストは隣の dev-transform-cache.test.mjs
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, stat, unlink, utimes, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/** 保存の形の版（保存の中身や指紋の作り方を変えたら上げる。古い保存は指紋が合わなくなり、使われずに片付く） */
export const ENTRY_FORMAT = 1;
/** 使わずにこの日数がたった保存を消す */
export const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** 保存の合計の上限（超えたら使っていない順に消す。1 つの作業場所の画面を全部入れて約 30MB） */
export const MAX_BYTES = 300 * 1024 * 1024;
/** 片付けの間隔（起動のたびに数千のファイルを数えない） */
export const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** 片付けを始めるまでの待ち（起動の読み込みと取り合わない） */
const PRUNE_DELAY_MS = 60 * 1000;
const PRUNE_MARK = ".pruned-at";

/** 値を、キーの並びによらない同じ文字列にする（設定の書き順で指紋が変わらないように） */
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * 変換の結果を左右する、ファイルの外の条件の指紋。versions はパッケージの名前と版（見つからなければ null）、config は変換の設定
 * （関数の値は JSON にならないので、渡す側が除いた形で渡す）
 */
export function environmentFingerprint({ versions, config }) {
  return stableStringify({ format: ENTRY_FORMAT, versions, config });
}

/**
 * 1 つの変換の指紋（保存のラベル）。code は transform に来た入力そのもの（ディスクのファイルではない。前の工程が書き換えた後の形）。
 * id は絶対パスなので、node_modules を共有する別の作業場所の同じファイルとは別の指紋になる
 */
export function transformKey({ fingerprint, environment, id, moduleType, code }) {
  const hash = createHash("sha256");
  for (const part of [fingerprint, environment ?? "", id, moduleType ?? "", code]) hash.update(part).update("\0");
  return hash.digest("hex");
}

/** 保存のファイルの場所（1 つのフォルダに数千を並べないよう、指紋の頭 2 文字で分ける） */
export function entryPath(dir, key) {
  return join(dir, key.slice(0, 2), `${key.slice(2)}.json`);
}

/** 保存する文字列。code が null は「この工程は何も変えなかった」（変換しない結果も覚え、次も babel を呼ばない） */
export function serializeEntry(result) {
  return JSON.stringify({ v: ENTRY_FORMAT, code: result?.code ?? null, map: result?.map ?? null });
}

/** 保存を読む。読めない・形が違うものは null（変換し直す） */
export function parseEntry(text) {
  let entry;
  try {
    entry = JSON.parse(text);
  } catch {
    return null;
  }
  if (!entry || typeof entry !== "object" || entry.v !== ENTRY_FORMAT) return null;
  if (entry.code !== null && typeof entry.code !== "string") return null;
  if (entry.map !== null && (typeof entry.map !== "object" || Array.isArray(entry.map))) return null;
  return { code: entry.code, map: entry.map };
}

/**
 * 消す保存を選ぶ。entries は { path, mtimeMs, size }（mtimeMs は最後に使った時刻。使うたびに付け直す）。
 * maxAgeMs より使っていないものと、残りの合計が maxBytes を超える分を使っていない順に
 */
export function staleEntries(entries, now, { maxAgeMs = MAX_AGE_MS, maxBytes = MAX_BYTES } = {}) {
  const stale = [];
  const kept = [];
  for (const e of entries) (now - e.mtimeMs > maxAgeMs ? stale : kept).push(e);
  let total = kept.reduce((sum, e) => sum + e.size, 0);
  kept.sort((a, b) => a.mtimeMs - b.mtimeMs);
  for (const e of kept) {
    if (total <= maxBytes) break;
    stale.push(e);
    total -= e.size;
  }
  return stale.map((e) => e.path);
}

/** 片付けの時期か（lastPrunedMs は前に片付けた時刻。なければ null） */
export function shouldPrune(lastPrunedMs, now, intervalMs = PRUNE_INTERVAL_MS) {
  return lastPrunedMs === null || now - lastPrunedMs >= intervalMs;
}

/** root から上へ node_modules をたどってパッケージの版を読む（Node が import で探す順と同じ）。見つからなければ null */
export function packageVersion(name, root) {
  for (let dir = resolve(root); ; dir = dirname(dir)) {
    const file = join(dir, "node_modules", name, "package.json");
    if (existsSync(file)) {
      try {
        return JSON.parse(readFileSync(file, "utf8")).version ?? null;
      } catch {
        return null;
      }
    }
    if (dirname(dir) === dir) return null;
  }
}

/** 書きかけを読ませない（一時ファイルに書いてから名前を変える。同じ名前への rename は差し替えになり、読む側は前か後のどちらかを見る） */
async function writeAtomic(file, text) {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, text);
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
}

/** 保存のフォルダの中のファイル（片付けの印を除く）を { path, mtimeMs, size } で数える */
async function listEntries(dir) {
  const entries = [];
  for (const shard of await readdir(dir).catch(() => [])) {
    if (shard === PRUNE_MARK) continue;
    for (const name of await readdir(join(dir, shard)).catch(() => [])) {
      const path = join(dir, shard, name);
      const s = await stat(path).catch(() => null);
      if (s?.isFile()) entries.push({ path, mtimeMs: s.mtimeMs, size: s.size });
    }
  }
  return entries;
}

/**
 * 古い保存を消す（1 日に 1 回まで）。別の作業場所の開発サーバーと同時に動いても、消えていたものは飛ばすだけ。
 * 消したものを別のサーバーが読もうとしても、読めずに変換し直すだけ
 */
export async function pruneCache(dir, now = Date.now()) {
  const mark = join(dir, PRUNE_MARK);
  const last = await stat(mark).then((s) => s.mtimeMs, () => null);
  if (!shouldPrune(last, now)) return 0;
  await mkdir(dir, { recursive: true });
  // 印の時刻を now にそろえる（次の判定を、片付けた時刻からの間で測る）
  await writeFile(mark, "");
  await utimes(mark, new Date(now), new Date(now));
  const stale = staleEntries(await listEntries(dir), now);
  for (const path of stale) await unlink(path).catch(() => {});
  return stale.length;
}

/** transform のフックから、呼ぶ関数を取り出す（関数の形と { filter, handler } の形がある） */
function handlerOf(hook) {
  return typeof hook === "function" ? hook : hook?.handler;
}

/**
 * babel のプラグイン（@rolldown/plugin-babel の戻り値。Promise でもよい）の transform を、開発のときだけ保存を通すように包む。
 * 返すのは [包んだプラグイン, 開発のときだけ働く付き添い]。filter は元のオブジェクトをそのまま使う
 * （@rolldown/plugin-babel は configResolved で transform.filter を差し替えるので、フックのオブジェクトを取り替えない）。
 * options: versions に入れるパッケージの名前（packages）・変換の設定（config）・保存のフォルダ（dir。既定は Vite の cacheDir の下）
 */
export async function devTransformCache(pluginOrPromise, { packages, config, dir = null }) {
  const plugin = await pluginOrPromise;
  const inner = handlerOf(plugin.transform);
  if (!inner) throw new Error(`${plugin.name} に transform がありません（devTransformCache で包めない）`);
  // 開発のとき付き添いの configResolved が埋める。null のあいだ（build）は元の transform をそのまま呼ぶ
  let state = null;
  let warned = false;
  const warnOnce = (message) => {
    if (warned) return;
    warned = true;
    state?.logger.warn(`[dev-transform-cache] ${message}（変換は続ける）`);
  };

  async function cached(code, id, opts) {
    if (!state) return inner.call(this, code, id, opts);
    const key = transformKey({ fingerprint: state.fingerprint, environment: this.environment?.name ?? null, id, moduleType: opts?.moduleType ?? null, code });
    const file = entryPath(state.dir, key);
    const hit = parseEntry(await readFile(file, "utf8").catch(() => ""));
    if (hit) {
      // 最後に使った時刻を付け直す（片付けはこの時刻で古いものを選ぶ。atime は macOS では当てにならない）
      const now = new Date();
      utimes(file, now, now).catch(() => {});
      return hit.code === null ? undefined : { code: hit.code, map: hit.map };
    }
    const result = await inner.call(this, code, id, opts);
    writeAtomic(file, serializeEntry(result)).catch((err) => warnOnce(`保存に失敗しました: ${err.message}`));
    return result;
  }

  if (typeof plugin.transform === "function") plugin.transform = cached;
  else plugin.transform.handler = cached;

  const companion = {
    name: "kickoff-dev-transform-cache",
    apply: "serve",
    configResolved(resolved) {
      // 画面の root（src/app/renderer）から上へたどり、リポジトリの node_modules の版を読む
      const versions = Object.fromEntries(packages.map((name) => [name, packageVersion(name, resolved.root)]));
      state = {
        dir: dir ?? join(resolved.cacheDir, "dev-transform"),
        fingerprint: environmentFingerprint({ versions, config: { plugin: plugin.name, ...config } }),
        logger: resolved.logger,
      };
    },
    configureServer() {
      const target = state?.dir;
      if (!target) return;
      const timer = setTimeout(() => pruneCache(target).catch((err) => warnOnce(`古い保存の片付けに失敗しました: ${err.message}`)), PRUNE_DELAY_MS);
      // 片付けを待って開発サーバーの終了を遅らせない
      timer.unref();
    },
  };
  return [plugin, companion];
}
