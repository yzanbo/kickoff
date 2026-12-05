// API のテスト: 分岐・巻き戻し・ファイルを戻す（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";

test("AI の切り替えより前の時点への巻き戻し・分岐は記録で引き継ぎ（区切りは写しを置き直す）、ファイルは戻さない", async () => {
  const { call, api, project, store, runner, provider } = setup({ features: ["chat", "childChats"] });
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "前の発言" } })).body.id;
  await until(() => !runner.isBusy(chatId));
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "2" } });
  await until(() => !runner.isBusy(chatId) && store.events.list(chatId).filter((e) => e.type === "result").length === 2);
  const [firstUser, secondUser] = store.events.list(chatId).filter((e) => e.type === "user");
  const firstResult = store.events.list(chatId).find((e) => e.type === "result")!;
  store.events.add(chatId, { type: "provider_switched", from: "claude", to: "codex", handoff_context: "前の引き継ぎ" });
  // 離れた AI の覚え: 巻き戻す発言より前まで引き継いだものは残し、消す記録まで引き継いだものは捨てる
  store.chatProviderSessions.save(chatId, "gemini", "agy-old", firstResult.id);
  store.chatProviderSessions.save(chatId, "cursor", "cursor-old", store.events.latestId(chatId));
  const files = await call("POST", `/api/chats/${chatId}/rewind-files`, { event_id: firstUser.id, dry_run: true });
  assert.equal(files.status, 400);
  assert.match(files.body.error, /AI を切り替える前/);

  // 分岐: 写さずに、その時点までの記録で引き継ぐ（区切りは起点と引き継ぎを外して置き直す）
  const forked = await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: firstResult.id } });
  assert.equal(forked.status, 201);
  assert.equal(forked.body.session_id, null);
  const forkedEvents = store.events.list(forked.body.id);
  assert.deepEqual(forkedEvents.map((e) => e.type), ["user", "effort", "result", "provider_switched", "transcript_handoff", "notice"]);
  assert.deepEqual(forkedEvents[3].data, { from: "claude", to: "codex" });
  assert.match(JSON.stringify(forkedEvents[4].data), /前の発言/);

  // 巻き戻し: 区切りより前の発言へも巻き戻せ、新しい会話に記録を添えて送る
  const rewound = await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: secondUser.id, text: "2 を書き直し" } });
  assert.equal(rewound.status, 200);
  assert.equal(rewound.body.session_id, null);
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 3);
  assert.equal(provider.forks.length, 0);
  assert.equal(provider.resumes.at(-1), null);
  assert.match(provider.lastTurnContext ?? "", /会話の記録です[\s\S]*前の発言/);
  assert.deepEqual(store.chatProviderSessions.list(chatId).map((r) => r.provider), ["gemini"]);
  const after = store.events.list(chatId);
  assert.deepEqual(after.slice(0, 7).map((e) => e.type), ["user", "effort", "result", "provider_switched", "transcript_handoff", "notice", "user"]);
  assert.deepEqual(after[3].data, { from: "claude", to: "codex" });
  // 置き直した区切りより前の発言へは、まだファイルを戻せない
  assert.equal((await call("POST", `/api/chats/${chatId}/rewind-files`, { event_id: firstUser.id, dry_run: true })).status, 400);
  // 最後まで終わったら、記録はもう添えない
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "3" } });
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 4);
  assert.equal(provider.lastTurnContext, null);
});

test("分岐の API: 作業の終わりの時点までの会話を新しいチャットに写す（元のチャットは変えない）", async () => {
  const { api, project, store, runner, provider } = setup({ features: ["chat", "childChats"] });
  const chatId = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => store.chats.get(chatId)?.status === "completed");
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "2" } });
  await until(() => !runner.isBusy(chatId) && store.events.list(chatId).filter((e) => e.type === "result").length === 2);
  const events = store.events.list(chatId);
  const first = events.find((e) => e.type === "result")!;
  assert.deepEqual([(first.data as { session_id?: string }).session_id, (first.data as { message_id?: string }).message_id], ["s1", "m1"]);

  const forked = await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: first.id } });
  assert.equal(forked.status, 201);
  assert.equal(forked.body.title, `${store.chats.get(chatId)!.title}（分岐）`);
  assert.equal(forked.body.session_id, "fork-1");
  assert.deepEqual(provider.forks, [["s1", "m1", project.repo_path]]);
  // 写した記録は時刻もそのまま、最後に分岐した知らせ
  const copied = store.events.list(forked.body.id);
  // 作業の始めの予定の深さ（effort）も写す
  assert.deepEqual(copied.map((e) => e.type), ["user", "effort", "result", "notice"]);
  assert.equal(copied[0].created_at, events[0].created_at);
  assert.equal(store.events.list(chatId).length, events.length);

  // 分岐できない時点・見つからないチャット
  const user = events.find((e) => e.type === "user")!;
  assert.deepEqual(await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: user.id } }), { status: 400, body: { error: "この時点からは分岐できません" } });
  assert.equal((await api("POST /api/chats/:chatId/fork", { params: { chatId: 999 }, body: { event_id: first.id } })).status, 404);
  // 作業中は分岐できない
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "3" } });
  assert.equal((await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: first.id } })).status, 409);
  release();
  await until(() => !runner.isBusy(chatId));
});

test("巻き戻し・分岐は、止めた作業の終わりを起点にしない（その時点のメッセージはセッションに残らないことがある）", async () => {
  const { api, project, store, provider } = setup({ features: ["chat", "childChats"] });
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => store.chats.get(chatId)?.status === "completed");
  const completed = store.events.list(chatId).find((e) => e.type === "result")!;
  // 以前の記録の形: 止めた作業の終わりにも message_id が付いている
  store.events.add(chatId, { type: "user", text: "2" , message_uuid: "u1" });
  const cancelled = store.events.add(chatId, { type: "result", status: "cancelled", session_id: "s9", message_id: "m9" });
  const third = store.events.add(chatId, { type: "user", text: "3" , message_uuid: "u2" });
  assert.equal((await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: cancelled.id } })).status, 400);
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: third.id, text: "3 を書き直し" } })).status, 200);
  const data = completed.data as { session_id: string; message_id: string };
  assert.deepEqual(provider.forks.at(-1), [data.session_id, data.message_id, project.repo_path]);
});

test("巻き戻しの API: 自分の発言の手前まで戻し、書き直した文で送り直す（添付は引き継ぐ）", async () => {
  const { call, api, project, store, runner, provider } = setup({ features: ["chat", "childChats"] });
  const attachment = { kind: "file", id: randomUUID(), name: "a.txt", mime: "text/plain", size: 1 };
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => store.chats.get(chatId)?.status === "completed");
  await call("POST", `/api/chats/${chatId}/messages`, { text: "2", attachments: [attachment] });
  await until(() => !runner.isBusy(chatId) && store.events.list(chatId).filter((e) => e.type === "result").length === 2);
  const before = store.events.list(chatId);
  const [firstUser, secondUser] = before.filter((e) => e.type === "user");
  const firstResult = before.find((e) => e.type === "result")!;

  // 消える記録から聞いた子チャットと、残る記録から聞いた子チャット
  const lost = store.chats.create({ project_id: project.id, provider: "claude", title: "消える記録の子", status: "completed", parent_chat_id: chatId, parent_event_id: before.at(-1)!.id });
  const kept = store.chats.create({ project_id: project.id, provider: "claude", title: "残る記録の子", status: "completed", parent_chat_id: chatId, parent_event_id: firstResult.id });

  // 2 回目の発言を巻き戻す: 1 回目の終わりの時点から分岐し、その後ろの記録を消して、書き直した文を送る
  const rewound = await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: secondUser.id, text: "2 を書き直し", options: { model: "m-x" } } });
  assert.equal(rewound.status, 200);
  assert.equal(rewound.body.id, chatId);
  assert.equal(rewound.body.model, "m-x");
  assert.deepEqual(provider.forks, [["s1", "m1", project.repo_path]]);
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 3);
  assert.equal(provider.resumes[2], "fork-1");
  const after = store.events.list(chatId);
  assert.deepEqual(after.map((e) => e.type), ["user", "effort", "result", "notice", "user", "effort", "result"]);
  assert.deepEqual(after.slice(0, 3), before.slice(0, 3));
  assert.ok(after[3].id > firstResult.id && after[4].id > secondUser.id);
  // 置き場を失った子チャットは巻き戻しのお知らせに付け替え、残る記録から聞いた子はそのまま
  assert.equal(store.chats.get(lost.id)!.parent_event_id, after[3].id);
  assert.equal(store.chats.get(kept.id)!.parent_event_id, firstResult.id);
  const { message_uuid, ...rewrittenData } = after[4].data as { message_uuid?: string };
  assert.deepEqual(rewrittenData, { text: "2 を書き直し", attachments: [attachment] });
  // 発言には Claude Code に渡した ID を残す（ファイルを戻すときの目印）
  assert.equal(message_uuid, provider.promptIds[2]);
  // 消した発言は全文検索にも残らない
  assert.deepEqual(store.events.search("書き直し", { chatId }).map((h) => h.event_id), [after[4].id]);
  assert.deepEqual(store.events.search("2", { chatId }).map((h) => h.event_id), [after[4].id]);

  // 最初の発言を巻き戻す: 分岐せず、セッションを空にして最初から
  const forks = provider.forks.length;
  const resent = await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: firstUser.id, text: "やり直し" } });
  assert.equal(resent.status, 200);
  assert.equal(resent.body.session_id, null);
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 4);
  assert.equal(provider.forks.length, forks);
  assert.equal(provider.resumes[3], null);
  assert.equal(provider.prompts[3], "やり直し");
  assert.deepEqual(store.events.list(chatId).map((e) => e.type), ["notice", "user", "effort", "result"]);

  // 自分の発言でない・ほかのチャットのイベント・見つからないチャットは断る
  const events = store.events.list(chatId);
  const result = events.find((e) => e.type === "result")!;
  const user = events.find((e) => e.type === "user")!;
  const notMine = await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: result.id, text: "x" } });
  assert.deepEqual(notMine, { status: 400, body: { error: "自分の発言のところからだけ巻き戻せます" } });
  const otherId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "別" } })).body.id;
  await until(() => !runner.isBusy(otherId));
  const otherUser = store.events.list(otherId).find((e) => e.type === "user")!;
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: otherUser.id, text: "x" } })).status, 400);
  assert.equal((await call("POST", `/api/chats/${chatId}/rewind`, { text: "x" })).status, 400);
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: 999 }, body: { event_id: user.id, text: "x" } })).status, 404);
  // 文も添付もなければ送れない
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: user.id, text: "  " } })).status, 400);

  // 作業中は断り、記録も待ちの列も変えない
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "3" } });
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "待ち", when: "later" } });
  const busyEvents = store.events.list(chatId).length;
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: user.id, text: "x" } })).status, 409);
  assert.equal(store.events.list(chatId).length, busyEvents);
  assert.equal(runner.live(chatId).queue.messages.length, 1);
  release();
  await until(() => !runner.isBusy(chatId) && runner.live(chatId).queue.messages.length === 0);
  // ほかのチャットの記録は変わらない
  assert.deepEqual(store.events.list(otherId).map((e) => e.type), ["user", "effort", "result"]);
});

test("巻き戻すと、消した記録の頭（巻き戻した発言の ID）を SSE の chat_events_deleted で 1 回だけ知らせる", async () => {
  const { api, project, store, runner, provider, bus } = setup({ features: ["chat", "childChats"] });
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => store.chats.get(chatId)?.status === "completed");
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "2" } });
  await until(() => !runner.isBusy(chatId) && store.events.list(chatId).filter((e) => e.type === "result").length === 2);
  const secondUser = store.events.list(chatId).filter((e) => e.type === "user")[1];
  const deleted: unknown[] = [];
  bus.subscribe((e) => e.type === "chat_events_deleted" && deleted.push(e));
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: secondUser.id, text: "2 を書き直し" } })).status, 200);
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 3);
  assert.deepEqual(deleted, [{ type: "chat_events_deleted", project_id: project.id, chat_id: chatId, from_event_id: secondUser.id }]);
});

test("ファイルを戻す API: 自分の発言を送る前の状態にファイルだけ戻す（会話はそのまま）。dry_run は量だけ。戻せない・作業中は断る", async () => {
  const { api, project, store, runner, provider } = setup({ features: ["chat", "childChats"] });
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => store.chats.get(chatId)?.status === "completed");
  const [user] = store.events.list(chatId).filter((e) => e.type === "user");
  const messageId = user.type === "user" ? user.data.message_uuid : "";
  assert.equal(messageId, provider.promptIds[0]);

  // 量だけを見る（戻さない・お知らせも残さない）
  const dry = await api("POST /api/chats/:chatId/rewind-files", { params: { chatId: chatId }, body: { event_id: user.id, dry_run: true } });
  assert.deepEqual(dry.body, provider.rewindResult);
  assert.deepEqual(provider.rewinds, [["s1", messageId, project.repo_path, true]]);
  const events = store.events.list(chatId).length;
  // 戻す: お知らせを残し、会話の記録は消さない
  const done = await api("POST /api/chats/:chatId/rewind-files", { params: { chatId: chatId }, body: { event_id: user.id } });
  // 応答は dry_run と同じ形（キーは files_changed。本当に戻したときの結果には変わったファイルが付かないので、先に量を測ってから戻す）
  assert.deepEqual(done.body, provider.rewindResult);
  assert.deepEqual(provider.rewinds.slice(1).map((r) => r[3]), [true, false]);
  const after = store.events.list(chatId);
  assert.equal(after.length, events + 1);
  assert.match(JSON.stringify(after.at(-1)!.data), /2 個のファイル: a\.ts、b\.ts/);

  // 戻せない（Claude Code が断った）・作業中
  provider.rewindResult = { can_rewind: false, error: "No file checkpoint found" };
  assert.equal((await api("POST /api/chats/:chatId/rewind-files", { params: { chatId: chatId }, body: { event_id: user.id, dry_run: true } })).status, 400);
  provider.rewindResult = { can_rewind: true, files_changed: [] };
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "2" } });
  await until(() => runner.isBusy(chatId));
  assert.equal((await api("POST /api/chats/:chatId/rewind-files", { params: { chatId: chatId }, body: { event_id: user.id } })).status, 409);
  release();
  await until(() => !runner.isBusy(chatId));
});

test("巻き戻しの API: restore_files なら、分岐する前にファイルも戻す（ファイルの記録は元のセッションにあるため）", async () => {
  const { api, project, store, runner, provider } = setup({ features: ["chat", "childChats"] });
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => store.chats.get(chatId)?.status === "completed");
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "2" } });
  await until(() => !runner.isBusy(chatId) && store.events.list(chatId).filter((e) => e.type === "result").length === 2);
  const second = store.events.list(chatId).filter((e) => e.type === "user")[1];
  const messageId = (second.data as { message_uuid: string }).message_uuid;
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: second.id, text: "2'", restore_files: true } })).status, 200);
  // 元のセッション（s1）で（量を測って）戻してから、分岐する
  assert.deepEqual(provider.rewinds, [
    ["s1", messageId, project.repo_path, true],
    ["s1", messageId, project.repo_path, false],
  ]);
  assert.equal(provider.forks.length, 1);
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 3);
  assert.ok(store.events.list(chatId).some((e) => e.type === "notice" && /ファイルもこの発言を送る前の状態に戻しました/.test(JSON.stringify(e.data))));
  // 戻せなければ、何も消さずに 400
  provider.rewindResult = { can_rewind: false };
  const count = store.events.list(chatId).length;
  const third = store.events.list(chatId).filter((e) => e.type === "user")[1];
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: third.id, text: "x", restore_files: true } })).status, 400);
  assert.equal(store.events.list(chatId).length, count);
});

test("巻き戻し・分岐: 写せない AI は記録で引き継ぎ、丸ごとしか写せない AI は会話の最後の時点だけ丸ごと写す", async () => {
  const { api, project, store, runner, provider } = setup({ features: ["chat", "childChats"] });
  const chatId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "1" } })).body.id;
  await until(() => !runner.isBusy(chatId));
  await api("POST /api/chats/:chatId/messages", { params: { chatId: chatId }, body: { text: "2" } });
  await until(() => !runner.isBusy(chatId) && store.events.list(chatId).filter((e) => e.type === "result").length === 2);
  const [firstResult, secondResult] = store.events.list(chatId).filter((e) => e.type === "result");
  const copied: [string, string][] = [];
  Object.assign(provider, { fork: undefined, copySession: async (sessionId: string, cwd: string) => (copied.push([sessionId, cwd]), `copy-${copied.length}`) });
  // 最後の時点からの分岐は丸ごと写す。途中の時点は記録で
  const last = await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: secondResult.id } });
  assert.equal(last.body.session_id, "copy-1");
  assert.deepEqual(copied, [[store.chats.get(chatId)!.session_id, project.repo_path]]);
  assert.ok(!store.events.list(last.body.id).some((e) => e.type === "transcript_handoff"));
  const middle = await api("POST /api/chats/:chatId/fork", { params: { chatId: chatId }, body: { event_id: firstResult.id } });
  assert.equal(middle.body.session_id, null);
  assert.ok(store.events.list(middle.body.id).some((e) => e.type === "transcript_handoff"));
  // 巻き戻しはいつも記録で（その発言のやり取りがセッションに残っているため）
  Object.assign(provider, { copySession: undefined });
  const secondUser = store.events.list(chatId).filter((e) => e.type === "user")[1];
  assert.equal((await api("POST /api/chats/:chatId/rewind", { params: { chatId: chatId }, body: { event_id: secondUser.id, text: "x" } })).status, 200);
  await until(() => !runner.isBusy(chatId) && provider.prompts.length === 3);
  assert.equal(copied.length, 1);
  assert.match(provider.lastTurnContext ?? "", /会話の記録です/);
  assert.ok(store.events.list(chatId).some((e) => e.type === "transcript_handoff"));
});
