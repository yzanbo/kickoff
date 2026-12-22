// 裏で開いた一時の会話: 開いたらすぐ控え、CLI のプロセスが終わってから消す（用事が失敗しても）
import assert from "node:assert/strict";
import { test } from "vitest";
import { until } from "@/foundation/core/testing/until";
import { geminiProvider } from "@/features/ai/core/providers/gemini/provider";
import { StdioRpc, type StdioProcess } from "@/features/ai/core/providers/stdioRpc";
import { fakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { closeTemporary } from "./tempSession";

function prepare() {
  const agent = fakeAcpAgent();
  const log: string[] = [];
  const temporary = {
    begin: (id: string) => void log.push(`開く ${id}（止めた回数 ${agent.killed}）`),
    finish: (id: string) => void log.push(`消す ${id}（止めた回数 ${agent.killed}）`),
  };
  return { agent, log, provider: geminiProvider({ spawn: agent.spawn, env: {}, temporary }) };
}
const DONE = ["開く ses-1（止めた回数 0）", "消す ses-1（止めた回数 1）"];

test("ログインの確かめと 1 回だけの問い合わせで開いた会話は、開いたら控え、agy を止めてから消す。問い合わせが失敗しても消す", async () => {
  const status = prepare();
  await status.provider.status();
  await until(() => status.log.length === 2);
  assert.deepEqual(status.log, DONE);

  const failing = prepare();
  failing.agent.handle("session/prompt", () => Promise.reject(new Error("壊れた")));
  await assert.rejects(failing.provider.ask("名前を付けて"), /壊れた/);
  await until(() => failing.log.length === 2);
  assert.deepEqual(failing.log, DONE);
});

test("会話を開けなければ、控えも消しもしない", async () => {
  const t = prepare();
  t.agent.handle("session/new", () => Promise.reject(new Error("開けない")));
  await assert.rejects(t.provider.ask("名前を付けて"), /開けない/);
  await until(() => t.agent.killed === 1);
  assert.deepEqual(t.log, []);
});

test("止めても CLI のプロセスが終わらなければ、まだ消さない（控えに残し、毎時の片付けに任せる）", async () => {
  const exits: (() => void)[] = [];
  const proc: StdioProcess = { write: () => {}, onLine: () => {}, onExit: (fn) => void exits.push(() => fn(0, "")), kill: () => {} };
  const rpc = new StdioRpc(proc, () => {}, async () => null, undefined, { label: "agy", provider: "gemini" });
  const finished: string[] = [];
  closeTemporary(rpc, "ses-1", { begin: () => {}, finish: (id) => void finished.push(id) });
  assert.equal(await rpc.exited(5), false);
  assert.deepEqual(finished, []);
  for (const exit of exits) exit();
  assert.equal(await rpc.exited(5), true);
  await until(() => finished.length === 1);
});
