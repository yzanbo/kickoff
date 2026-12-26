import assert from "node:assert/strict";
import { test } from "vitest";
import { pairingLink } from "@shared/devices/pairing";
import type { PairingPollResult } from "@shared/devices/types";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { API_VERSION_HEADER } from "@shared/foundation/api/version";
import { ApiError, createHostApi } from "./hostApi";
import { claimPairing, normalizeHostUrl, PAIRING_ANSWER_MS, PAIRING_POLL_MS, parsePairingLink, waitForPairing, withdrawPairing } from "./pairing";
import { hostMismatch } from "./version";

test("parsePairingLink: 本体の画面の QR（pairingLink）を読み、つなぐ先・番号・本体の ID に分ける。ほかの QR・http は読まない", () => {
  const link = pairingLink("https://mac.tailnet.ts.net/", "123456", "host-1")!;
  assert.deepEqual(parsePairingLink(link), { url: "https://mac.tailnet.ts.net", code: "123456", host_id: "host-1" });
  // 開発版を別のポートで出したとき
  assert.deepEqual(parsePairingLink("https://mac.tailnet.ts.net:8443/pair?code=123-456&host=h"), { url: "https://mac.tailnet.ts.net:8443", code: "123456", host_id: "h" });
  assert.equal(parsePairingLink("http://mac.tailnet.ts.net/pair?code=123456"), null);
  assert.equal(parsePairingLink("https://example.com/other?code=123456"), null);
  assert.equal(parsePairingLink("https://mac.ts.net/pair?code=12"), null);
  assert.equal(parsePairingLink("not a url"), null);
});

test("normalizeHostUrl: https を補い、末尾の / を落とす。http は断る", () => {
  assert.equal(normalizeHostUrl("mac.tailnet.ts.net/"), "https://mac.tailnet.ts.net");
  assert.equal(normalizeHostUrl(" https://mac.tailnet.ts.net:8443 "), "https://mac.tailnet.ts.net:8443");
  assert.equal(normalizeHostUrl("http://192.168.1.2:4318"), null);
  assert.equal(normalizeHostUrl(""), null);
});

test("hostMismatch: 本体が受けるアプリの下限より古ければアプリの更新、本体の版がアプリの下限より古ければ本体の更新", () => {
  assert.equal(hostMismatch({ api_version: 1, min_client_api_version: 1 }), null);
  assert.equal(hostMismatch({ api_version: 9, min_client_api_version: 9 }), "client_too_old");
  assert.equal(hostMismatch({ api_version: 0, min_client_api_version: 0 }), "host_too_old");
});

test("createHostApi: 取り決めのキーで、トークンと API の版の見出しを付けて呼び、断られたら状態と印の ApiError", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith("/api/chats/1/messages")) return new Response(JSON.stringify({ error: "この Mac だけ", code: "device_forbidden" }), { status: 403 });
    if (url.endsWith("/cancel")) return new Response(null, { status: 204 });
    return new Response(JSON.stringify([{ id: 1 }]), { status: 200 });
  }) as unknown as typeof fetch;
  const client = createHostApi({ url: "https://mac.ts.net", token: "t" }, fakeFetch);
  assert.deepEqual(await client.api("GET /api/projects"), [{ id: 1 }]);
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer t");
  assert.equal(headers[API_VERSION_HEADER], "1");
  assert.equal(await client.api("POST /api/chats/:chatId/cancel", { params: { chatId: 1 } }), undefined);
  await assert.rejects(client.api("POST /api/chats/:chatId/messages", { params: { chatId: 1 }, body: { text: "hi" } }), (e: unknown) => e instanceof ApiError && e.status === 403 && e.code === "device_forbidden");
  assert.equal(JSON.parse(String(calls[2].init.body)).text, "hi");
  assert.equal(client.terminalSocketUrl("api:x", 40, 12), "wss://mac.ts.net/api/terminals/api%3Ax/ws?cols=40&rows=12");
});

test("claimPairing: 番号と名前で頼み、断られたら本体の文で失敗", async () => {
  const fakeFetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { code: string };
    if (body.code === "000000") return new Response(JSON.stringify({ error: "番号が違います" }), { status: 400 });
    return new Response(JSON.stringify({ request_id: "r", secret: "s", host_id: "h", url }), { status: 201 });
  }) as unknown as typeof fetch;
  const ok = await claimPairing({ url: "https://m.ts.net", code: "123456", host_id: "h" }, "Pixel", fakeFetch);
  assert.equal(ok.request_id, "r");
  await assert.rejects(claimPairing({ url: "https://m.ts.net", code: "000000", host_id: null }, "Pixel", fakeFetch), /番号が違います/);
});

test("waitForPairing: 通信が失敗しても聞き続け、聞けたら知らせを消し、答えが出たら終わる", async () => {
  const clock = createFakeScheduler();
  const answers: (() => Promise<PairingPollResult>)[] = [
    async () => ({ status: "pending" }),
    async () => Promise.reject(new Error("Network request failed")),
    async () => ({ status: "pending" }),
    async () => ({ status: "denied" }),
  ];
  const told: (string | null)[] = [];
  const settled: string[] = [];
  const stop = waitForPairing(() => answers.shift()!(), (e) => told.push(e), (r) => settled.push(r.status), () => assert.fail("答えが出たら取り下げない"), clock);
  for (let i = 0; i < 4; i++) {
    await Promise.resolve().then(() => {}).then(() => {});
    clock.advance(PAIRING_POLL_MS);
  }
  assert.deepEqual([told, settled, clock.pending.timers], [[null, "Network request failed", null, null], ["denied"], 0]);
  stop();
});

test("waitForPairing: 答えの出る前にやめたら、待っていた答えも次の聞き直しも捨て、本体の頼みを 1 回だけ取り下げる", async () => {
  const clock = createFakeScheduler();
  const told: (string | null)[] = [];
  let withdrawn = 0;
  const stop = waitForPairing(async () => ({ status: "pending" }), (e) => told.push(e), () => assert.fail("答えは出ない"), () => withdrawn++, clock);
  stop();
  stop();
  await Promise.resolve();
  assert.deepEqual([told, withdrawn, clock.pending.timers], [[], 1, 0]);
});

test("waitForPairing: 答えが返ってこなければ次を聞き、遅れて届いた承認も 1 回だけ受ける", async () => {
  const clock = createFakeScheduler();
  const answers: ((r: PairingPollResult) => void)[] = [];
  const settled: string[] = [];
  waitForPairing(() => new Promise((r) => answers.push(r)), () => {}, (r) => settled.push(r.status), () => assert.fail("取り下げない"), clock);
  clock.advance(PAIRING_ANSWER_MS);
  assert.equal(answers.length, 2);
  answers[0]({ status: "approved", token: "t", device_id: 1, host_id: "h" });
  await new Promise((r) => setImmediate(r));
  answers[1]({ status: "expired" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([settled, clock.pending.timers], [["approved"], 0]);
});

test("withdrawPairing: 頼みの鍵を添えて取り下げ、本体に届かなくても投げない", async () => {
  const calls: [string, unknown][] = [];
  const claim = { request_id: "r/1", secret: "s", host_id: "h" };
  await withdrawPairing("https://m.ts.net", claim, (async (url: string, init: RequestInit) => {
    calls.push([url, JSON.parse(String(init.body))]);
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch);
  assert.deepEqual(calls, [["https://m.ts.net/pairing/requests/r%2F1/withdraw", { secret: "s" }]]);
  await withdrawPairing("https://m.ts.net", claim, async () => Promise.reject(new Error("Network request failed")));
});
