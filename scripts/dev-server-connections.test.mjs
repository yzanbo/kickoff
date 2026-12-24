import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { onTestFinished, test } from "vitest";
import { devServerConnections, listenOnBothLoopbacks, otherLoopback, reloadUntilDrawn } from "./dev-server-connections.mjs";

/** host:port で待つ「ok」と答えるサーバー（テストの終わりに閉じる） */
async function okServer(host, port = 0) {
  const server = http.createServer((_req, res) => res.end("ok"));
  server.listen(port, host);
  await once(server, "listening");
  onTestFinished(() => void (server.close(), server.closeAllConnections()));
  return server;
}

const get = async (host, port) => (await fetch(`http://${host}:${port}/`, { headers: { connection: "close" } })).text();

test("otherLoopback: localhost のもう一方の番地（外へ開いた番地には足さない）", () => {
  assert.equal(otherLoopback("::1"), "127.0.0.1");
  assert.equal(otherLoopback("127.0.0.1"), "::1");
  assert.equal(otherLoopback("0.0.0.0"), null);
  assert.equal(otherLoopback("::"), null);
});

test("片方の番地で待つサーバーが、もう一方の番地で受けた接続にも答え、閉じると両方で待たなくなる", async () => {
  const server = await okServer("::1");
  const { port } = server.address();
  const second = listenOnBothLoopbacks(server, assert.fail);
  await once(second, "listening");
  assert.equal(await get("[::1]", port), "ok");
  assert.equal(await get("127.0.0.1", port), "ok");
  server.close();
  await once(second, "close");
  await assert.rejects(get("127.0.0.1", port));
});

test("もう一方の番地がほかのアプリに使われていたら、知らせて 1 つの番地だけで動く", async () => {
  const taken = await okServer("127.0.0.1");
  const { port } = taken.address();
  const server = await okServer("::1", port);
  const message = await new Promise((resolve) => void listenOnBothLoopbacks(server, resolve));
  assert.match(message, /127\.0\.0\.1:\d+ では待てません（.*EADDRINUSE/);
  assert.equal(await get("[::1]", port), "ok");
});

test("開発サーバーのときだけ働き、使い終わった接続を画面が閉じるまで（5 分）残す", async () => {
  const plugin = devServerConnections();
  assert.equal(plugin.apply, "serve");
  const server = http.createServer();
  onTestFinished(() => void server.close());
  const used = [];
  const vite = { middlewares: { use: (...args) => used.push(args) }, config: { logger: { warn: assert.fail } } };
  plugin.configureServer({ ...vite, httpServer: server });
  assert.ok(server.keepAliveTimeout > 5 * 60 * 1000);
  // 入口の HTML が読むスクリプトの道で、読み込み直しの関数を配る
  const [path, serve] = used[0];
  assert.deepEqual(plugin.transformIndexHtml(), [{ tag: "script", attrs: { src: path }, injectTo: "head-prepend" }]);
  let body = "";
  serve({}, { setHeader: () => {}, end: (text) => void (body = text) });
  assert.equal(body, `(${reloadUntilDrawn})(window);`);
  // HTTP のサーバーを持たない使い方（ミドルウェアだけ）では、接続には触らない
  plugin.configureServer({ ...vite, httpServer: null });
});

/** 画面の偽物（読み込み直した回数を数える。session は読み込み直しても残る） */
function fakePage({ session = new Map(), drawn = false, overlay = false, now = 0 } = {}) {
  const handlers = {};
  const page = { reloads: 0, session };
  reloadUntilDrawn({
    addEventListener: (type, handler) => void (handlers[type] = handler),
    setTimeout: (fn) => fn(),
    Date: { now: () => now },
    document: { querySelector: (selector) => ((selector === "vite-error-overlay" ? overlay : !drawn) ? {} : null) },
    sessionStorage: { getItem: (key) => session.get(key) ?? null, setItem: (key, value) => void session.set(key, value) },
    location: { reload: () => void page.reloads++ },
  });
  return Object.assign(page, {
    /** 入口のスクリプトを読めなかった */
    entryFailed: () => handlers.error({ target: { tagName: "SCRIPT" } }),
    /** 入口があとから読む部品を読めなかった */
    partFailed: (reason = new TypeError("Failed to fetch dynamically imported module: http://localhost:5173/registry.ts")) => handlers.unhandledrejection({ reason }),
    imageFailed: () => handlers.error({ target: { tagName: "IMG" } }),
  });
}

test("描く前に部品を読めなかった画面は読み込み直す（一度にいくつ読めなくても 1 回）", () => {
  const entry = fakePage();
  entry.entryFailed();
  entry.partFailed();
  assert.equal(entry.reloads, 1);
  const part = fakePage();
  part.partFailed();
  assert.equal(part.reloads, 1);
});

test("描いたあと・Vite が誤りを出しているとき・部品の読み込みではない失敗では、読み込み直さない", () => {
  for (const page of [fakePage({ drawn: true }), fakePage({ overlay: true })]) {
    page.entryFailed();
    page.partFailed();
    assert.equal(page.reloads, 0);
  }
  const page = fakePage();
  page.imageFailed();
  page.partFailed(new Error("ほかの誤り"));
  assert.equal(page.reloads, 0);
});

test("続けて読めないときは 3 回でやめ、1 分たてばまた読み込み直す", () => {
  const session = new Map();
  const reloadsAt = (now) => {
    const page = fakePage({ session, now });
    page.partFailed();
    return page.reloads;
  };
  assert.deepEqual([1_000_000, 1_002_000, 1_004_000, 1_006_000].map(reloadsAt), [1, 1, 1, 0]);
  assert.equal(reloadsAt(1_064_000), 1);
});
