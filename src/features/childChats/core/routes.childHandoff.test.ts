// API のテスト: サブエージェントに子チャットで聞く・親チャットに渡す・親から外す・AI が子チャットを作るときの設定と作り方（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup, until, watchTools } from "@/app/core/testing/testServer";
import { chatOf, eventsOf, isBusy, liveOf, sendAndWait, untilIdle } from "@/features/chat/core/testing";

/** 1 回送って終わったチャットを作る */
const finishedChat = (ctx: ReturnType<typeof setup>, text = "親の質問") => sendAndWait(ctx, { projectId: ctx.project.id, text });

/** 裏で動かしたサブエージェント（ID a1・依頼つき・報告済み）がいる、終わったチャットを作る */
async function chatWithSubagent(ctx: ReturnType<typeof setup>) {
  ctx.provider.emits = [
    { type: "tool_use", id: "tu1", name: "Agent", input: { description: "調査", prompt: "src の構成を調べて", subagent_type: "Explore" } },
    { type: "subagent", task_id: "a1", tool_use_id: "tu1", description: "調査", status: "running" },
    { type: "subagent", task_id: "a1", tool_use_id: "tu1", description: "", status: "completed", summary: "見つけたのは 3 件" },
    { type: "tool_result", tool_use_id: "tu1", content: "見つけたのは 3 件", is_error: false },
  ];
  const id = await finishedChat(ctx);
  ctx.provider.emits = [];
  return id;
}

/** 子チャットの最初の発言と、添付したサブエージェントの記録の中身 */
async function firstMessage(ctx: ReturnType<typeof setup>, childId: number) {
  const user = (await eventsOf(ctx, childId)).find((e) => e.type === "user");
  assert.ok(user?.type === "user");
  const file = await ctx.uploads.resolve(user.data.attachments![0].id);
  return { text: user.data.text, attachments: user.data.attachments!, markdown: fs.readFileSync(file!.path, "utf8") };
}

test("サブエージェントに子チャットで聞く: 会話の記録を Claude Code から読んで添付にし、起動した呼び出しから子チャットを始める（会話は引き継がない）", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const parentId = await chatWithSubagent(ctx);
  ctx.provider.subagentLogs.a1 = [
    { kind: "user", text: "src の構成を調べて" },
    { kind: "assistant", text: "見ていきます。" },
    { kind: "tool", name: "Bash", input: { command: "ls src" }, result: "core\nrenderer", isError: false },
    { kind: "user", text: "テストも見て" },
  ];
  const created = await ctx.api("POST /api/chats/:chatId/subagents/:agentId/children", { params: { chatId: parentId, agentId: "a1" }, body: { text: "core には何がある？" } });
  assert.equal(created.status, 201);
  const child = created.body;
  const call = (await eventsOf(ctx, parentId)).find((e) => e.type === "tool_use" && e.data.id === "tu1")!;
  assert.equal(child.parent_chat_id, parentId);
  assert.equal(child.parent_event_id, call.id);
  assert.equal(child.title, "core には何がある？");
  assert.deepEqual(ctx.provider.subagentLogCalls, [["s1", "a1", ctx.project.repo_path]]);
  assert.deepEqual(ctx.provider.forks, []);
  const { text, attachments, markdown } = await firstMessage(ctx, child.id);
  assert.equal(attachments[0].name, "サブエージェントの記録-調査.md");
  assert.ok(text.startsWith("【サブエージェントについて聞く】「調査」（ID: a1）"));
  assert.ok(text.endsWith("\n---\ncore には何がある？"));
  for (const part of ["## 依頼（メインエージェントから）\n\nsrc の構成を調べて", "## サブエージェント\n\n見ていきます。", "### ツール Bash", "ls src", "core\nrenderer", "## 追加の指示（メインエージェントから）\n\nテストも見て", "## 親への報告\n\n見つけたのは 3 件", "種類 Explore"]) {
    assert.ok(markdown.includes(part), part);
  }
  const notice = (await eventsOf(ctx, child.id)).find((e) => e.type === "notice");
  assert.ok(notice?.type === "notice" && notice.data.message.includes("会話の記録を添えて始めました"));
  await untilIdle(ctx, child.id);
  assert.equal(ctx.provider.resumes.at(-1), null);
});

test("サブエージェントに子チャットで聞く: Claude Code から記録が読めなければ Kickoff に残っている分（依頼・報告）を添える。知らないサブエージェントは 400", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const parentId = await chatWithSubagent(ctx);
  const child = (await ctx.api("POST /api/chats/:chatId/subagents/:agentId/children", { params: { chatId: parentId, agentId: "a1" }, body: { text: "どうだった？" } })).body;
  const { markdown } = await firstMessage(ctx, child.id);
  assert.ok(markdown.includes("## 依頼（メインエージェントから）\n\nsrc の構成を調べて"));
  assert.ok(markdown.includes("## 親への報告\n\n見つけたのは 3 件"));
  const notice = (await eventsOf(ctx, child.id)).find((e) => e.type === "notice");
  assert.ok(notice?.type === "notice" && notice.data.message.includes("読めなかったので"));
  await untilIdle(ctx, child.id);
  assert.equal((await ctx.api("POST /api/chats/:chatId/subagents/:agentId/children", { params: { chatId: parentId, agentId: "zz" }, body: { text: "?" } })).status, 400);
  assert.equal((await ctx.api("POST /api/chats/:chatId/subagents/:agentId/children", { params: { chatId: parentId, agentId: "a1" }, body: { text: "" } })).status, 400);
});

/** 依頼文を返して終わった子チャットを作る（最後の返答は「依頼文の本文」。途中の「確認します」は最後の返答ではない） */
async function childWithReply(ctx: ReturnType<typeof setup>, parentId: number) {
  ctx.provider.emits = [
    { type: "text", text: "確認します" },
    { type: "tool_use", id: "r1", name: "Read", input: { file_path: "a.ts" } },
    { type: "tool_result", tool_use_id: "r1", content: "…", is_error: false },
    { type: "text", text: "子チャット「依頼」で検討した結果、次をお願いします。" },
  ];
  const child = await chatOf(ctx, await sendAndWait(ctx, { projectId: ctx.project.id, text: "依頼", parentChatId: parentId }));
  ctx.provider.emits = [];
  const end = (await eventsOf(ctx, child.id)).find((e) => e.type === "result")!;
  return { child, end };
}

test("親チャットに渡す: 作業の最後の返答を、引用・見出しなしで親に送る・送信待ちに足す・入力欄用に返し、親の発言には出どころ、子には渡した記録を残す", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api } = ctx;
  const parentId = await finishedChat(ctx);
  const { child, end } = await childWithReply(ctx, parentId);
  const reply = "子チャット「依頼」で検討した結果、次をお願いします。";
  const from = { chat_id: child.id, title: child.title };

  // 入力欄: 親には何も送らず、渡す文を返す。渡したら、子チャットを既読にする
  assert.equal((await chatOf(ctx, child.id)).unread, true);
  const composer = await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "composer", turn_event_id: end.id } });
  assert.equal(composer.status, 200);
  assert.deepEqual(composer.body, { text: reply, parent_chat_id: parentId, sent: null });
  assert.equal((await chatOf(ctx, child.id)).unread, false);

  // 今すぐ送る: 親が作業していなければそのまま送り、発言に出どころ
  const sent = await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "send", turn_event_id: end.id } });
  assert.equal(sent.body.sent, "sent");
  const user = (await eventsOf(ctx, parentId)).findLast((e) => e.type === "user");
  assert.ok(user?.type === "user");
  assert.equal(user.data.text, reply);
  assert.deepEqual(user.data.handoff_from, from);
  await untilIdle(ctx, parentId);

  // 送信待ち: 作業していなくても送らずに列の最後へ（出どころ付き）
  const queued = await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "queue", turn_event_id: end.id } });
  assert.equal(queued.body.sent, "queued");
  const message = (await liveOf(ctx, parentId)).queue.messages.at(-1);
  assert.equal(message?.text, reply);
  assert.deepEqual(message?.handoff_from, from);
  assert.equal(await isBusy(ctx, parentId), false);

  // 子には、渡すたびに渡し方の記録
  const handoffs = (await eventsOf(ctx, child.id)).flatMap((e) => (e.type === "handoff" ? [e.data.via] : []));
  assert.deepEqual(handoffs, ["composer", "send", "queue"]);
});

test("親チャットに渡す: 親のないチャット・作業の終わりでない記録・止めた作業は 400、親がアーカイブ済みなら 409", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { call, api, store } = ctx;
  const parentId = await finishedChat(ctx);
  const { child, end } = await childWithReply(ctx, parentId);
  const parentEnd = (await eventsOf(ctx, parentId)).find((e) => e.type === "result")!;
  assert.equal((await api("POST /api/chats/:chatId/handoff", { params: { chatId: parentId }, body: { via: "send", turn_event_id: parentEnd.id } })).status, 400);
  const user = (await eventsOf(ctx, child.id)).find((e) => e.type === "user")!;
  assert.equal((await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "send", turn_event_id: user.id } })).status, 400);
  const cancelled = store.events.add(child.id, { type: "result", status: "cancelled" });
  assert.equal((await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "send", turn_event_id: cancelled.id } })).status, 400);
  assert.equal((await call("POST", `/api/chats/${child.id}/handoff`, { via: "elsewhere", turn_event_id: end.id })).status, 400);
  store.chats.archive(parentId, true);
  assert.equal((await api("POST /api/chats/:chatId/handoff", { params: { chatId: child.id }, body: { via: "send", turn_event_id: end.id } })).status, 409);
  // 渡せなかったものは記録しない
  assert.equal((await eventsOf(ctx, child.id)).filter((e) => e.type === "handoff").length, 0);
});

/** 親 → 子 → 孫 → ひ孫 の家系を作る（どれも 1 回送って終わったもの。子は親の最後の返答から聞いた形） */
async function family(ctx: ReturnType<typeof setup>) {
  const { api } = ctx;
  const root = await finishedChat(ctx);
  const event = (await eventsOf(ctx, root)).find((e) => e.type === "result")!;
  const child = (await api("POST /api/chats/:chatId/children", { params: { chatId: root }, body: { text: "子", inherit: false, event_id: event.id } })).body;
  await untilIdle(ctx, child.id);
  const grandchild = (await api("POST /api/chats/:chatId/children", { params: { chatId: child.id }, body: { text: "孫", inherit: false } })).body;
  await untilIdle(ctx, grandchild.id);
  const great = (await api("POST /api/chats/:chatId/children", { params: { chatId: grandchild.id }, body: { text: "ひ孫", inherit: false } })).body;
  await untilIdle(ctx, great.id);
  return { root, child: child.id as number, grandchild: grandchild.id as number, great: great.id as number };
}

test("親から外す: 親のないチャットにしてグループへ入れる。聞いた発言・一緒にアーカイブした印を消し、お知らせを残す。子孫はついていく", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api, store, project } = ctx;
  const { root, child, grandchild, great } = await family(ctx);
  const anchor = (await chatOf(ctx, child)).parent_event_id;
  assert.ok(anchor !== null, "聞いた記録を指さずに作っても、親のいちばん新しい記録を持つ");
  const group = store.groups.create(project.id, "本筋");
  // 親と一緒にアーカイブしたあとで外すと、アーカイブ済みのまま親のないチャットになり、親を戻しても一緒には戻らない
  await api("PATCH /api/chats/:chatId", { params: { chatId: root }, body: { archived: true } });
  const res = await api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null, group_id: group.id } });
  assert.equal(res.status, 200);
  assert.equal(res.body.parent_chat_id, null);
  assert.equal(res.body.parent_event_id, null);
  assert.equal(res.body.group_id, group.id);
  assert.ok(res.body.archived_at);
  await api("PATCH /api/chats/:chatId", { params: { chatId: root }, body: { archived: false } });
  assert.ok((await chatOf(ctx, child)).archived_at, "親を戻しても、外したチャットは戻らない");
  assert.deepEqual(store.chats.descendants(root), []);
  assert.deepEqual(store.chats.descendants(child).map((c) => c.id), [great, grandchild]);
  assert.equal((await chatOf(ctx, grandchild)).parent_chat_id, child);
  const notice = (await eventsOf(ctx, child)).at(-1);
  assert.deepEqual(notice?.type === "notice" && notice.data.message, `「${(await chatOf(ctx, root)).title}」から外しました`);
  // 元の親の記録には、聞いた記録を指して「外した」ことを残す（流れでは、その記録の下に出す）
  const moved = (await eventsOf(ctx, root)).at(-1);
  assert.deepEqual(moved?.type === "child_moved" && moved.data, { chat_id: child, title: res.body.title, anchor_event_id: anchor, to_chat_id: null });
});

test("親から外す: archived: false なら、アーカイブ済みのものを一緒に戻す（一緒にしまった子孫も。子孫だけを先にしまっていたものは残す）。アーカイブしていなければ、外すだけ", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api, call, store, project } = ctx;
  const { root, child, grandchild, great } = await family(ctx);
  const group = store.groups.create(project.id, "本筋");
  for (const chatId of [great, root]) await api("PATCH /api/chats/:chatId", { params: { chatId }, body: { archived: true } });
  const restored = await api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null, group_id: group.id, archived: false } });
  assert.deepEqual([restored.status, restored.body.parent_chat_id, restored.body.group_id, restored.body.archived_at], [200, null, group.id, null]);
  assert.equal((await chatOf(ctx, grandchild)).archived_at, null);
  assert.ok((await chatOf(ctx, great)).archived_at);
  assert.ok((await chatOf(ctx, root)).archived_at, "元の親は、しまったまま");
  // しまう頼みは受けない（外すのと一緒にできるのは、戻すだけ）
  assert.equal((await call("POST", `/api/chats/${grandchild}/detach`, { parent_chat_id: null, archived: true })).status, 400);
  const active = await api("POST /api/chats/:chatId/detach", { params: { chatId: grandchild }, body: { parent_chat_id: null, archived: false } });
  assert.deepEqual([active.status, active.body.parent_chat_id, active.body.archived_at], [200, null, null]);
});

test("親から外す: 孫・ひ孫は自分の先祖の子に上げられる（いまの親・先祖でないチャット・親のないチャットは 400）", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api, store } = ctx;
  const { root, child, grandchild, great } = await family(ctx);
  const other = await finishedChat(ctx, "ほか");
  // ひ孫を、いちばん上の親の子に上げる（孫の下にいたひ孫はついていかず、ひ孫自身の子孫だけがついていく）
  const raised = await api("POST /api/chats/:chatId/detach", { params: { chatId: great }, body: { parent_chat_id: root } });
  assert.equal(raised.status, 200);
  assert.equal(raised.body.parent_chat_id, root);
  assert.equal(raised.body.group_id, null);
  // 上げた先では、その時点のいちばん新しい記録から聞いたことにし、元の親には「上へ移した」ことを残す
  const rootEvents = await eventsOf(ctx, root);
  assert.equal(raised.body.parent_event_id, rootEvents.at(-1)!.id);
  const moved = (await eventsOf(ctx, grandchild)).at(-1);
  assert.equal(moved?.type === "child_moved" && moved.data.chat_id === great && moved.data.to_chat_id, root);
  const notice = (await eventsOf(ctx, great)).at(-1);
  assert.equal(notice?.type === "notice" && notice.data.message, `「${(await chatOf(ctx, grandchild)).title}」から「${(await chatOf(ctx, root)).title}」の子にしました`);
  // いまの親・自分の子孫・関係のないチャット・グループを付けての上げ・親のないチャットは断る
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: grandchild }, body: { parent_chat_id: child } })).status, 400);
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: grandchild }, body: { parent_chat_id: other } })).status, 400);
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: grandchild }, body: { parent_chat_id: grandchild } })).status, 400);
  const group = store.groups.create(ctx.project.id, "g");
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: grandchild }, body: { parent_chat_id: root, group_id: group.id } })).status, 400);
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: root }, body: { parent_chat_id: null } })).status, 400);
  assert.equal((await chatOf(ctx, grandchild)).parent_chat_id, child);
});

test("親から外す: 作業中なら 409（その下の孫が作業中でも、外すのは子だけなので外せる）。ほかのプロジェクトのグループは 400", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api, store, provider } = ctx;
  const { child, grandchild } = await family(ctx);
  const elsewhere = store.projects.create({ name: "別", repo_path: tempDir(), provider: "claude" });
  const foreignGroup = store.groups.create(elsewhere.id, "よそ");
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null, group_id: foreignGroup.id } })).status, 400);
  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: child }, body: { text: "続き" } });
  await until(() => isBusy(ctx, child));
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null } })).status, 409);
  release();
  await untilIdle(ctx, child);
  // 孫を作業中にしても、子は外せる
  const release2 = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params: { chatId: grandchild }, body: { text: "続き" } });
  await until(() => isBusy(ctx, grandchild));
  assert.equal((await api("POST /api/chats/:chatId/detach", { params: { chatId: child }, body: { parent_chat_id: null } })).status, 200);
  release2();
  await untilIdle(ctx, grandchild);
});

test("設定: AI がチャットを作るとき（既定は毎回聞く。毎回聞く / 聞かずに作る / 作らせない のほかは 400）", async () => {
  const { call } = setup({ features: ["childChats", "settings", "workplaceMove"] });
  assert.equal((await call("GET", "/api/settings")).body.ai_create_chat, "ask");
  assert.equal((await call("PUT", "/api/settings", { ai_create_chat: "allow" })).body.ai_create_chat, "allow");
  assert.equal((await call("PUT", "/api/settings", { ai_create_chat: "off" })).body.ai_create_chat, "off");
  assert.equal((await call("PUT", "/api/settings", { ai_create_chat: "always" })).status, 400);
});

test("AI が作る子チャット: 親の会話を引き継げたら、親の最後まで終わった作業から写して始め、引き継いだことを AI に返す", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const tools = watchTools(ctx, ctx.mcpTools);
  const parentId = await finishedChat(ctx);
  assert.ok(tools.names().includes("create_chat"), "親のないチャットにはチャットを作るツールを渡す");
  const result = await tools.call("create_chat", { relation: "child", text: "ここを調べて" });
  assert.match(result, /いまの作業より前に終わったところまでを引き継いでいます/);
  const child = ctx.store.chats.descendants(parentId)[0];
  assert.equal(child.parent_chat_id, parentId);
  await until(async () => (await chatOf(ctx, child.id)).session_id?.startsWith("fork-") === true);
  await untilIdle(ctx, child.id);
});

test("子チャット: 聞かずに開く子チャットは、プロジェクトの AI ではなく親と同じ AI で作る（親の会話を写すため。メモの仕様書「0028」の G5）", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api } = ctx;
  const parentId: number = (await api("POST /api/projects/:projectId/chats", { params: { projectId: ctx.project.id }, body: { text: "親の質問", provider: "codex" } })).body.id;
  await until(async () => (await chatOf(ctx, parentId)).status === "completed");
  const child = (await api("POST /api/chats/:chatId/children", { params: { chatId: parentId }, body: { text: "", inherit: true } })).body;
  assert.equal(ctx.project.provider, "claude");
  assert.equal(child.provider, "codex");
  assert.equal(child.model, null);
});

test("書けたら渡す: 頼んだ依頼文の作業が終わったら、今すぐ送る・送信待ちはコアが親に渡し、入力欄に入れるは画面に頼む（child_handoff_due）", async () => {
  const ctx = setup({ features: ["childChats", "settings", "workplaceMove"] });
  const { api, bus } = ctx;
  const parentId = await finishedChat(ctx);
  const { child } = await childWithReply(ctx, parentId);
  const due: { chat_id: number; turn_event_id: number }[] = [];
  bus.subscribe((e) => e.type === "child_handoff_due" && due.push({ chat_id: e.chat_id, turn_event_id: e.turn_event_id }));
  const ask = async (via: "composer" | "send" | "queue") => {
    ctx.provider.emits = [{ type: "text", text: `まとめ（${via}）` }];
    await api("POST /api/chats/:chatId/messages", { params: { chatId: child.id }, body: { text: "依頼文を書いて", handoff_request: true, handoff_auto: via } });
    await untilIdle(ctx, child.id);
    ctx.provider.emits = [];
    return (await eventsOf(ctx, child.id)).findLast((e) => e.type === "result")!;
  };

  // 送信待ち: 親の列の最後に、出どころ付きで足す。子には渡した記録が残り、既読になる
  await ask("queue");
  await until(async () => (await liveOf(ctx, parentId)).queue.messages.at(-1)?.text === "まとめ（queue）");
  assert.deepEqual((await liveOf(ctx, parentId)).queue.messages.at(-1)?.handoff_from, { chat_id: child.id, title: child.title });
  await until(async () => (await eventsOf(ctx, child.id)).some((e) => e.type === "handoff" && e.data.via === "queue"));
  assert.equal((await chatOf(ctx, child.id)).unread, false);
  assert.deepEqual(due, []);

  // 入力欄に入れる: コアは渡さず、画面に頼む（受けた画面が、渡す関数を呼んで入力欄に入れる）
  const end = await ask("composer");
  await until(() => due.length === 1);
  assert.deepEqual(due, [{ chat_id: child.id, turn_event_id: end.id }]);
  assert.equal((await eventsOf(ctx, child.id)).filter((e) => e.type === "handoff").length, 1);
});
