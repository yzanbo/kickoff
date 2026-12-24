import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { onTestFinished, test } from "vitest";
import { devServerConnections, listenOnBothLoopbacks, otherLoopback } from "./dev-server-connections.mjs";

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
  plugin.configureServer({ httpServer: server, config: { logger: { warn: assert.fail } } });
  assert.ok(server.keepAliveTimeout > 5 * 60 * 1000);
  // HTTP のサーバーを持たない使い方（ミドルウェアだけ）では何もしない
  plugin.configureServer({ httpServer: null, config: { logger: { warn: assert.fail } } });
});
