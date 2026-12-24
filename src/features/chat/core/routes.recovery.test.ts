// API のテスト: 止まったあとの再開（通信の切断・使用枠の上限。共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { MAX_AUTO_RESUMES } from "@/features/chat/core/run/machine/recovery";
import { RESUME_PROMPT, USAGE_RESUME_PROMPT } from "@shared/chat/prompts";
import { settle } from "@shared/foundation/testing/async";
import { setup, until } from "@/app/core/testing/testServer";

test("通信の切断: 送信待ちを送らずに止めて、つながったら自動で再開し、終わったら送信待ちを戻して送る", async () => {
  const { api, project, runner, provider, network, store } = setup({ features: ["chat", "settings"] });
  const release = provider.hold();
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => provider.prompts.length === 1);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "次", when: "later" } });
  // 作業中に通信が切れて失敗する
  provider.networkFailures = 1;
  network.online = false;
  release();
  await until(() => runner.live(chatId).reconnect !== null);
  assert.equal(store.chats.get(chatId)?.status, "failed");
  assert.equal(runner.live(chatId).queue.paused, true);
  assert.deepEqual(runner.live(chatId).queue.messages.map((m) => m.text), ["次"]);
  assert.deepEqual((await api("GET /api/chats/:chatId", { params: { chatId: chatId } })).body.live.reconnect, { attempts: 0, max: MAX_AUTO_RESUMES, agents: [], workflows: [] });
  assert.ok(store.events.list(chatId).some((e) => e.type === "notice" && /自動で再開します/.test(JSON.stringify(e.data))));
  // つながらない間は何も送らない（送信待ちも送らない）。見張りが 2 回確かめても送っていない
  const checked = network.checks.online;
  await until(() => network.checks.online >= checked + 2);
  assert.deepEqual(provider.prompts, ["1"]);

  // つながったら「続けて」を送り、終わったら止めておいた送信待ちを戻して送る
  network.online = true;
  await until(() => provider.prompts.includes(RESUME_PROMPT));
  await until(() => provider.prompts.at(-1) === "次" && !runner.isBusy(chatId));
  assert.equal(runner.live(chatId).queue.paused, false);
  assert.equal(runner.live(chatId).reconnect, null);
});

test("通信の切断: つながるのを待っている間にアプリを終えたら、起動したときの再開の確かめの印を付ける（使用枠の上限を待つものは付けない）", async () => {
  const { api, project, runner, provider, network, store } = setup({ features: ["chat", "settings"] });
  const release = provider.hold();
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => provider.prompts.length === 1);
  provider.networkFailures = 1;
  network.online = false;
  release();
  await until(() => runner.live(chatId).reconnect !== null);
  runner.shutdown();
  assert.deepEqual(store.chats.recoverInterrupted("中断しました"), [chatId]);
});

test("通信の切断: 通信で止まったサブエージェントは、自動で再開するときに名前と ID を添えて続きから再開を頼む（自分で止めたものは頼まない）", async () => {
  const { call, api, project, runner, provider, network, store } = setup({ features: ["chat", "settings"] });
  network.online = false;
  provider.networkFailures = 1;
  // 裏で動かした 2 件: 調査は通信で親ごと止まり、レビューは自分で止めた
  provider.emits = [
    { type: "tool_use", id: "tu1", name: "Agent", input: { description: "調査", prompt: "調べて" } },
    { type: "tool_result", tool_use_id: "tu1", content: "Async agent launched successfully.\nagentId: a1", is_error: false },
    { type: "subagent", task_id: "a1", tool_use_id: "tu1", description: "調査", status: "running" },
    { type: "tool_use", id: "tu2", name: "Agent", input: { description: "レビュー" } },
    { type: "tool_result", tool_use_id: "tu2", content: "Async agent launched successfully.\nagentId: a2", is_error: false },
    { type: "subagent", task_id: "a2", tool_use_id: "tu2", description: "レビュー", status: "stopped" },
  ];
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => runner.live(chatId).reconnect !== null);
  provider.emits = [];
  // つながるのを待っている間は、続きから再開を頼むサブエージェントの名前も返す（画面の待っている行に添える）
  assert.deepEqual((await call("GET", `/api/chats/${chatId}`)).body.live.reconnect.agents, ["調査"]);
  const events = store.events.list(chatId);
  // 実行の終わりの記録に通信の切断の印。お知らせには、止まったサブエージェントの名前を添える
  assert.ok(events.some((e) => e.type === "result" && (e.data as { network?: boolean }).network === true));
  assert.ok(events.some((e) => e.type === "notice" && /通信で止まったサブエージェント 1 件（調査）/.test(JSON.stringify(e.data))));
  // 作業の終わりとともに止まった、という（通信でないときの）お知らせは出さない
  assert.ok(!events.some((e) => e.type === "notice" && /作業の終わりとともに止まりました/.test(JSON.stringify(e.data))));

  network.online = true;
  await until(() => provider.prompts.length === 2 && !runner.isBusy(chatId));
  const resume = provider.prompts[1];
  assert.ok(resume.startsWith(RESUME_PROMPT));
  assert.match(resume, /「調査」（ID: a1）/);
  assert.doesNotMatch(resume, /a2/);
});

test("通信の切断: 続けて何度も止まったら、再開するかを聞き（回答待ち）、再開するで数え直して送る", async () => {
  const { api, project, runner, provider, network, approvals } = setup({ features: ["chat", "settings"] });
  network.online = true;
  // 最初の作業と、自動の再開の 3 回がすべて通信で失敗する
  provider.networkFailures = 1 + MAX_AUTO_RESUMES;
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => approvals.list({ chatId }).length === 1);
  const [ask] = approvals.list({ chatId });
  assert.equal(ask.kind, "reconnect");
  assert.equal(provider.prompts.filter((p) => p === RESUME_PROMPT).length, MAX_AUTO_RESUMES);
  assert.equal(runner.live(chatId).reconnect, null);

  // 再開する: すぐ「続けて」を送る（こんどは続く）
  assert.equal((await api("POST /api/approvals/:approvalId", { params: { approvalId: ask.id }, body: { action: "allow" } })).status, 204);
  await until(() => provider.prompts.filter((p) => p === RESUME_PROMPT).length === MAX_AUTO_RESUMES + 1 && !runner.isBusy(chatId));
  assert.equal(approvals.list({ chatId }).length, 0);
});

test("使用枠の上限: 送信待ちを止め、枠が戻ったら続けるかを聞く（勝手に再開しない）。続けるで再開し、終わったら送信待ちを戻す", async () => {
  const { api, project, runner, provider, approvals, store } = setup({ features: ["chat", "settings"] });
  const release = provider.hold();
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => provider.prompts.length === 1);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "次の指示", when: "later" } });
  // 枠が戻る時刻はもう過ぎている（すぐ聞く）
  provider.usageLimits = [new Date(Date.now() - 120_000).toISOString()];
  release();
  await until(() => approvals.list({ chatId }).length === 1);
  const [ask] = approvals.list({ chatId });
  assert.equal(ask.kind, "usage_limit");
  assert.match(ask.description ?? "", /送信待ちは、再開した作業が終わってから送ります/);
  // 聞いている間は何も送らず、送信待ちは止めてある
  assert.equal(provider.prompts.length, 1);
  assert.equal(runner.live(chatId).queue.paused, true);
  assert.ok(store.events.list(chatId).some((e) => e.type === "notice" && /使用枠の上限に達したため止まりました/.test(JSON.stringify(e.data))));

  // 続ける: 「続けて」を送り、終わったら送信待ちを戻して送る
  assert.equal((await api("POST /api/approvals/:approvalId", { params: { approvalId: ask.id }, body: { action: "allow" } })).status, 204);
  await until(() => provider.prompts.length === 3 && !runner.isBusy(chatId));
  assert.deepEqual(provider.prompts.slice(1), [USAGE_RESUME_PROMPT, "次の指示"]);
  assert.equal(runner.live(chatId).queue.paused, false);
});

test("使用枠の上限: 戻る前は聞かず、その間に自分で送ったら聞くのをやめる。やめるを選んだら送信待ちは止めたまま", async () => {
  const { api, project, runner, provider, approvals, network } = setup({ features: ["chat", "settings"] });
  // 枠が戻るのはまだ先
  provider.usageLimits = [new Date(Date.now() + 3_600_000).toISOString()];
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => !runner.isBusy(chatId));
  // 見張りが 2 回時刻を確かめても、まだ戻らないので聞かない
  const checked = network.checks.clock;
  await until(() => network.checks.clock >= checked + 2);
  assert.equal(approvals.list({ chatId }).length, 0);
  // 自分で送った: 待つのをやめる（送ったものは普通に動く）
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "自分で続ける" } });
  await until(() => provider.prompts.length === 2 && !runner.isBusy(chatId));

  // やめる: 送信待ちは止めたまま（自分で戻す）
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "2" } });
  await until(() => provider.prompts.length === 3);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "あとで", when: "later" } });
  provider.usageLimits = [new Date(Date.now() - 120_000).toISOString()];
  release();
  await until(() => approvals.list({ chatId }).length === 1);
  await api("POST /api/approvals/:approvalId", { params: { approvalId: approvals.list({ chatId })[0].id }, body: { action: "deny" } });
  await settle();
  assert.equal(provider.prompts.length, 3);
  assert.equal(runner.live(chatId).queue.paused, true);
  assert.deepEqual(runner.live(chatId).queue.messages.map((m) => m.text), ["あとで"]);
});

test("通信の切断: 自動で再開しない設定・「自動で再開しない」・自分で送ったときは待たない", async () => {
  const { call, api, project, runner, provider, network, store } = setup({ features: ["chat", "settings"] });
  network.online = false;
  // 設定で切ると、止まったことだけを知らせて待たない
  await call("PUT", "/api/settings", { auto_resume_on_reconnect: false });
  provider.networkFailures = 1;
  const a = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "a" } })).body.id;
  await until(() => store.chats.get(a)?.status === "failed");
  assert.equal(runner.live(a).reconnect, null);
  assert.equal((await api("DELETE /api/chats/:chatId/reconnect", { params: { chatId: a } })).status, 409);

  // 待っている間に「自動で再開しない」を押すと、つながっても送らない
  await call("PUT", "/api/settings", { auto_resume_on_reconnect: true });
  provider.networkFailures = 1;
  const b = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "b" } })).body.id;
  await until(() => runner.live(b).reconnect !== null);
  assert.equal((await api("DELETE /api/chats/:chatId/reconnect", { params: { chatId: b } })).status, 204);
  network.online = true;
  // 待つのをやめたので見張りは止まっている（つながっても送らない）
  await settle();
  assert.equal(provider.prompts.includes(RESUME_PROMPT), false);

  // 自分で送ったら、待つのをやめてそのまま送る
  network.online = false;
  provider.networkFailures = 1;
  const c = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "c" } })).body.id;
  await until(() => runner.live(c).reconnect !== null);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: c }, body: { text: "自分で続き" } });
  assert.equal(runner.live(c).reconnect, null);
  await until(() => !runner.isBusy(c));
  network.online = true;
  await settle();
  assert.equal(provider.prompts.includes(RESUME_PROMPT), false);
});

test("通信の切断のあとに使用枠の上限で止まっても、止めた送信待ちは再開した作業が最後まで終わったら戻して送る", async () => {
  const { api, project, runner, provider, network, approvals } = setup({ features: ["chat", "settings"] });
  const release = provider.hold();
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => provider.prompts.length === 1);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "次", when: "later" } });
  // 通信が切れて止まる: 送信待ちを止めて、つながるのを待つ
  provider.networkFailures = 1;
  network.online = false;
  release();
  await until(() => runner.live(chatId).reconnect !== null);
  assert.equal(runner.live(chatId).queue.paused, true);

  // つながって自動で再開したら、こんどは使用枠の上限で止まる（枠が戻る時刻はもう過ぎている）
  provider.usageLimits = [new Date(Date.now() - 120_000).toISOString()];
  network.online = true;
  await until(() => approvals.list({ chatId }).length === 1);
  const [ask] = approvals.list({ chatId });
  assert.equal(ask.kind, "usage_limit");
  // 送信待ちは止めたまま、使用枠の段取りが引き継ぐ（再開した作業が終わったら送ると伝える）
  assert.equal(runner.live(chatId).queue.paused, true);
  assert.match(ask.description ?? "", /送信待ちは、再開した作業が終わってから送ります/);

  // 続ける: 最後まで終わったら、止めておいた送信待ちを戻して送る
  await api("POST /api/approvals/:approvalId", { params: { approvalId: ask.id }, body: { action: "allow" } });
  await until(() => provider.prompts.at(-1) === "次" && !runner.isBusy(chatId));
  assert.deepEqual(provider.prompts.slice(1), [RESUME_PROMPT, USAGE_RESUME_PROMPT, "次"]);
  assert.equal(runner.live(chatId).queue.paused, false);
});

test("使用枠の上限のあとに通信の切断で止まっても、止めた送信待ちを自分で止めたものとみなさず、つながったら自動で再開する", async () => {
  const { api, project, runner, provider, network, approvals, store } = setup({ features: ["chat", "settings"] });
  const release = provider.hold();
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => provider.prompts.length === 1);
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "次", when: "later" } });
  // 使用枠の上限で止まる: 送信待ちを止めて、続けるかを聞く
  provider.usageLimits = [new Date(Date.now() - 120_000).toISOString()];
  release();
  await until(() => approvals.list({ chatId }).length === 1);

  // 続けると答えたら、こんどは通信が切れて止まる
  provider.networkFailures = 1;
  network.online = false;
  await api("POST /api/approvals/:approvalId", { params: { approvalId: approvals.list({ chatId })[0].id }, body: { action: "allow" } });
  await until(() => runner.live(chatId).reconnect !== null);
  assert.equal(runner.live(chatId).queue.paused, true);
  assert.ok(store.events.list(chatId).some((e) => e.type === "notice" && /つながったら自動で再開します/.test(JSON.stringify(e.data))));

  // つながったら自動で再開し、最後まで終わったら送信待ちを戻して送る
  network.online = true;
  await until(() => provider.prompts.at(-1) === "次" && !runner.isBusy(chatId));
  assert.deepEqual(provider.prompts.slice(1), [USAGE_RESUME_PROMPT, RESUME_PROMPT, "次"]);
  assert.equal(runner.live(chatId).queue.paused, false);
});
