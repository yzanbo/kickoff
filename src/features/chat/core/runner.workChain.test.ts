// 実行の受付（Runner）のテスト: 一続きの作業の保存と引き継ぎ（自動の再開・起動し直したあとの確かめ）と、上の機能に見せる止まった作業・その取り消し。
// 引き継ぐかの決まりは machine/workChain.test.ts
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { RESUME_PROMPT } from "@shared/chat/prompts";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { testFakes } from "@/app/core/testing/testEnv";
import { setup, until } from "@/app/core/testing/testServer";

/** 新しいチャットで送る（作ったチャットの ID） */
const start = async (t: ReturnType<typeof setup>, text: string): Promise<number> => (await t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text } })).body.id;

test("一続きの作業: 動かし始めたら新しく始めて保存し、通信の切断からの自動の再開は止まった作業のものを引き継ぐ。新しい指示は新しく始める", async () => {
  const t = setup({ features: ["chat", "settings"] });
  const { runner, provider, network, store } = t;
  const release = provider.hold();
  const chatId = await start(t, "1");
  await until(() => provider.prompts.length === 1);
  const first = runner.workChainOf(chatId);
  assert.ok(first);
  assert.deepEqual(store.chats.workChain(chatId), first);
  // 作業中は止まった作業ではない
  assert.equal(runner.stoppedWork(chatId), null);
  provider.networkFailures = 1;
  network.online = false;
  release();
  await until(() => runner.live(chatId).reconnect !== null);
  assert.deepEqual(runner.stoppedWork(chatId), { chain: first });

  network.online = true;
  await until(() => provider.prompts.includes(RESUME_PROMPT) && !runner.isBusy(chatId));
  assert.deepEqual([runner.workChainOf(chatId), runner.stoppedWork(chatId)], [first, null]);
  await t.api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "次" } });
  await until(() => provider.prompts.at(-1) === "次" && !runner.isBusy(chatId));
  const next = runner.workChainOf(chatId);
  assert.notEqual(next?.id, first.id);
  assert.deepEqual(store.chats.workChain(chatId), next);
});

test("止まった作業の取り消し: 通信の待ちはつながっても再開せず、使用枠の再開しますかの確かめは取り下げる（取り消していないチャットは再開する）", async () => {
  const t = setup({ features: ["chat", "settings"] });
  const { runner, provider, network, approvals } = t;
  network.online = false;
  provider.networkFailures = 2;
  const [forgotten, kept] = [await start(t, "取り消す"), await start(t, "残す")];
  await until(() => runner.stoppedWork(forgotten) !== null && runner.stoppedWork(kept) !== null);
  runner.forgetStoppedWork(forgotten);
  assert.deepEqual([runner.stoppedWork(forgotten), runner.live(forgotten).reconnect], [null, null]);
  network.online = true;
  await until(() => provider.prompts.filter((p) => p.startsWith(RESUME_PROMPT)).length === 1 && !runner.isBusy(kept));
  // 2 つのチャットの最初の指示が届く順は決まらないので、順を見ずに比べる。再開の指示は 1 回だけで、再開したのは取り消していないほう
  assert.deepEqual([provider.prompts.slice(0, 2).sort(), provider.prompts.slice(2)], [["取り消す", "残す"].sort(), [RESUME_PROMPT]]);
  assert.deepEqual([runner.stoppedWork(kept), runner.stoppedWork(forgotten), runner.live(forgotten).reconnect], [null, null, null]);
  assert.ok(runner.workChainOf(kept));

  // 使用枠の上限で止まり、枠が戻って再開するかを聞いている
  provider.usageLimits = [new Date(Date.now() - 120_000).toISOString()];
  const asked = await start(t, "枠");
  await until(() => approvals.list({ chatId: asked }).length === 1);
  assert.deepEqual(runner.stoppedWork(asked), { chain: runner.workChainOf(asked) });
  runner.forgetStoppedWork(asked);
  assert.deepEqual([approvals.list({ chatId: asked }), runner.stoppedWork(asked)], [[], null]);
});

test("一続きの作業: 起動し直しても残り、起動したときの確かめで続けると引き継ぐ。取り消したチャットには、もう作業を続けるかを聞かない", async () => {
  const fakes = testFakes(tempDir());
  const dbFile = path.join(tempDir(), "kickoff.db");
  const first = setup({ features: ["chat", "settings"], fakes, dbFile });
  const release = first.provider.hold();
  const [continued, forgotten] = [await start(first, "続ける"), await start(first, "取り消す")];
  await until(() => first.provider.prompts.length === 2);
  const chains = [first.runner.workChainOf(continued), first.runner.workChainOf(forgotten)];
  // アプリを終えて起動し直す（作業中だったチャットは起動したときの確かめで聞く）
  first.runner.shutdown();
  release();
  await until(() => !first.runner.isBusy(continued) && !first.runner.isBusy(forgotten));
  const next = setup({ features: ["chat", "settings"], fakes, dbFile });
  assert.deepEqual([next.runner.stoppedWork(continued), next.runner.stoppedWork(forgotten)], chains.map((chain) => ({ chain })));
  next.runner.forgetStoppedWork(forgotten);
  assert.deepEqual(next.runner.restartResumes().map((r) => r.chat_id), [continued]);

  await next.runner.resolveRestartResumes([{ chatId: continued, action: "continue" }]);
  await until(() => next.provider.prompts.some((p) => p.includes("アプリの終了で止まったところから")) && !next.runner.isBusy(continued));
  assert.deepEqual(next.runner.workChainOf(continued), chains[0]);
});
