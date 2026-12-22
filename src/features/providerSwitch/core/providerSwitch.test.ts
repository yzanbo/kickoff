import assert from "node:assert/strict";
import { test } from "vitest";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { setupCore } from "@/app/core/testing/testCore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { prepareAndCommitProviderSwitch, retryProviderHandoffPreparation } from "./providerSwitch";
import { UploadStore } from "@/features/attachments/core";

const git = async () => ({ context: "Git の状態: main", warning: null });

test("AI を切り替えると会話と Git を準備し、対象 AI の既定と以前のセッションを保存する", async () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.chats.update(chat.id, { session_id: "claude-1", context_window: 1_000_000, context_auto_compact_window: 400_000, context_auto_compact_threshold: 367_000, context_auto_compact_enabled: true });
  store.events.add(chat.id, { type: "user", text: "最初", message_uuid: "1" });
  const result = store.events.add(chat.id, { type: "result", status: "completed", session_id: "claude-1", message_id: "a" });
  store.chatProviderSessions.save(chat.id, "codex", "codex-1", null);
  store.settings.update({ provider_chat_defaults: { codex: { model: null, effort: null, permission_mode: "auto", fast_mode: false, auto_compact_tokens: null } } });
  const changed = await prepareAndCommitProviderSwitch({ store, uploads: new UploadStore(tempDir()), requireIdle: () => {}, git }, { chatId: chat.id, expectedProvider: "claude", target: "codex", queueWasPaused: false });
  assert.equal(changed.chat.provider, "codex");
  assert.equal(changed.chat.session_id, "codex-1");
  assert.equal(changed.chat.permission_mode, "auto");
  const { context_window, context_auto_compact_window, context_auto_compact_threshold, context_auto_compact_enabled } = changed.chat;
  assert.deepEqual([context_window, context_auto_compact_window, context_auto_compact_threshold, context_auto_compact_enabled], [null, null, null, null], "前の AI の上限と実測は消す");
  assert.equal(store.chatProviderSessions.get(chat.id, "claude")?.last_event_id, result.id);
  assert.match(store.chatProviderHandoffs.get(chat.id)!.context, /最初/);
  assert.match(store.chatProviderHandoffs.get(chat.id)!.context, /Git の状態: main/);
  assert.equal(store.chatProviderHandoffs.get(chat.id)!.state, "ready");
  assert.equal(store.events.list(chat.id).at(-1)?.type, "provider_switched");
  assert.equal(changed.warning, null);
});

test("準備に失敗しても AI を切り替えるが、引き継ぎを再試行するまで blocked にする", async () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.events.add(chat.id, { type: "user", text: "長".repeat(20_001), message_uuid: "1" });
  const uploads = new UploadStore(tempDir());
  const changed = await prepareAndCommitProviderSwitch({ store, uploads: { save: async () => { throw new Error("保存できません"); }, resolve: (id) => uploads.resolve(id), remove: (id) => uploads.remove(id) }, requireIdle: () => {}, git }, { chatId: chat.id, expectedProvider: "claude", target: "codex", queueWasPaused: true });
  assert.equal(changed.chat.provider, "codex");
  assert.match(changed.warning ?? "", /保存できません/);
  assert.equal(store.chatProviderHandoffs.get(chat.id)?.state, "blocked");
  assert.equal(store.chatProviderHandoffs.get(chat.id)?.queueWasPaused, true);
});

test("準備の間に会話が増えたら切り替えず、作った長文ファイルを片付ける", async () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.events.add(chat.id, { type: "user", text: "長".repeat(20_001), message_uuid: "1" });
  const uploads = new UploadStore(tempDir());
  const created: string[] = [];
  await assert.rejects(prepareAndCommitProviderSwitch({ store, uploads: { save: async (file) => { const saved = await uploads.save(file); created.push(saved.id); return saved; }, resolve: (id) => uploads.resolve(id), remove: (id) => uploads.remove(id) }, requireIdle: () => {}, git: async () => { store.events.add(chat.id, { type: "notice", message: "更新" }); return git(); } }, { chatId: chat.id, expectedProvider: "claude", target: "codex", queueWasPaused: false }), /会話が変わった/);
  assert.equal(store.chats.get(chat.id)?.provider, "claude");
  assert.equal(await uploads.resolve(created[0]), undefined);
});

test("準備の失敗は切り替え時点の会話でやり直し、長文の参照先とともに保存する", async () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.events.add(chat.id, { type: "user", text: "長".repeat(20_001), message_uuid: "1" });
  const uploads = new UploadStore(tempDir());
  const broken = { save: async () => { throw new Error("保存できません"); }, resolve: (id: string) => uploads.resolve(id), remove: (id: string) => uploads.remove(id) };
  await prepareAndCommitProviderSwitch({ store, uploads: broken, requireIdle: () => {}, git }, { chatId: chat.id, expectedProvider: "claude", target: "codex", queueWasPaused: true });
  store.events.add(chat.id, { type: "user", text: "切り替え後の指示", message_uuid: "2" });
  await retryProviderHandoffPreparation({ store, uploads, requireIdle: () => {}, git }, chat.id);
  const pending = store.chatProviderHandoffs.get(chat.id)!;
  assert.equal(pending.state, "ready");
  assert.equal(pending.queueWasPaused, true);
  assert.doesNotMatch(pending.context, /切り替え後の指示/);
  const event = store.events.get(pending.eventId)!;
  assert.equal(event.type, "provider_switched");
  if (event.type !== "provider_switched") throw new Error("unexpected event");
  assert.equal(event.data.handoff_attachments?.length, 1);
  assert.ok(await uploads.resolve(event.data.handoff_attachments![0].id));
});

test("再準備中に保留が変わったら保存せず、作成したファイルを片付ける", async () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.events.add(chat.id, { type: "user", text: "長".repeat(20_001), message_uuid: "1" });
  const uploads = new UploadStore(tempDir());
  await prepareAndCommitProviderSwitch({ store, uploads: { save: async () => { throw new Error("失敗"); }, resolve: (id) => uploads.resolve(id), remove: (id) => uploads.remove(id) }, requireIdle: () => {}, git }, { chatId: chat.id, expectedProvider: "claude", target: "codex", queueWasPaused: false });
  const created: string[] = [];
  await assert.rejects(retryProviderHandoffPreparation({ store, uploads: { save: async (file) => { const saved = await uploads.save(file); created.push(saved.id); return saved; }, resolve: (id) => uploads.resolve(id), remove: (id) => uploads.remove(id) }, requireIdle: () => {}, git: async () => { store.chatProviderHandoffs.remove(chat.id); return git(); } }, chat.id), /状態が変わった/);
  assert.equal(await uploads.resolve(created[0]), undefined);
});

test("Gemini へも替えられ、離れている間に作業場所を移していたら覚えた Gemini の会話は続けずに新しい会話で記録を渡す（Codex の覚えは移しても続ける）", async () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const deps = { store, uploads: new UploadStore(tempDir()), requireIdle: () => {}, git };
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.events.add(chat.id, { type: "user", text: "最初", message_uuid: "1" });
  const done = store.events.add(chat.id, { type: "result", status: "completed", session_id: "claude-1" });
  store.chatProviderSessions.save(chat.id, "gemini", "agy-old", done.id);
  store.chatProviderSessions.save(chat.id, "codex", "codex-old", done.id);
  const place = { project_id: project.id, worktree_path: null, branch: null, dir: project.repo_path };
  store.events.add(chat.id, { type: "workplace_moved", from: place, to: { ...place, worktree_path: "/w", dir: "/w" }, reason: "user" });
  const toGemini = await prepareAndCommitProviderSwitch(deps, { chatId: chat.id, expectedProvider: "claude", target: "gemini", queueWasPaused: false });
  assert.equal(toGemini.chat.provider, "gemini");
  assert.equal(toGemini.chat.session_id, null);
  assert.equal(store.chatProviderSessions.get(chat.id, "gemini"), undefined, "古い会話の覚えは捨てる");
  assert.match(store.chatProviderHandoffs.get(chat.id)!.context, /最初/, "覚えの位置より前の会話も渡す");
  const toCodex = await prepareAndCommitProviderSwitch(deps, { chatId: chat.id, expectedProvider: "gemini", target: "codex", queueWasPaused: false });
  assert.equal(toCodex.chat.session_id, "codex-old");
});

test("ToDo を引き継ぎに添える: 通常の切り替えと再試行（blocked からの回復）の両方で、替える前の AI の未完了と持ち越しのできなかった項目を含める", async () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const chat = store.chats.create({ project_id: project.id, provider: "gemini", title: "c", status: "completed" });
  store.chats.update(chat.id, { session_id: "ag-1" });
  store.events.add(chat.id, { type: "user", text: "直して", message_uuid: "1" });
  store.events.add(chat.id, { type: "init", session_id: "ag-1" });
  store.events.add(chat.id, {
    type: "todo_snapshot",
    session_id: "ag-1",
    items: [
      { id: null, content: "完了済み", status: "completed" },
      { id: null, content: "未完の実装", status: "in_progress" },
      { id: null, content: "テスト失敗", status: "failed" },
      { id: null, content: "手で済ませた", status: "failed" },
    ],
  });
  store.events.add(chat.id, { type: "result", status: "completed", session_id: "ag-1" });
  store.events.add(chat.id, { type: "todo_resolution", session_id: "ag-1", item_id: null, content: "手で済ませた", resolution: "done" });

  // 1) 初回の切り替え準備が失敗（長文ファイルの保存失敗）しても、再試行で provider_switched.from（gemini）と区切り前の全記録から ToDo を添える
  const longText = "長".repeat(20_001);
  store.events.add(chat.id, { type: "user", text: longText, message_uuid: "2" });
  store.events.add(chat.id, { type: "result", status: "completed", session_id: "ag-1" });
  const uploads = new UploadStore(tempDir());
  await prepareAndCommitProviderSwitch(
    { store, uploads: { save: async () => { throw new Error("保存失敗"); }, resolve: (id) => uploads.resolve(id), remove: (id) => uploads.remove(id) }, requireIdle: () => {}, git },
    { chatId: chat.id, expectedProvider: "gemini", target: "codex", queueWasPaused: false },
  );
  // 切り替え後・再試行前に別の記録が入っても、再試行は切り替え時点（before: pending.eventId）だけを見る
  store.events.add(chat.id, { type: "user", text: "あとから", message_uuid: "3" });
  await retryProviderHandoffPreparation({ store, uploads, requireIdle: () => {}, git }, chat.id);
  const retriedContext = store.chatProviderHandoffs.get(chat.id)!.context;
  assert.match(retriedContext, /前の AI（Gemini（Antigravity））の未完了の ToDo:/);
  assert.match(retriedContext, /- \[作業中\] 未完の実装/);
  assert.match(retriedContext, /- \[できなかった\] テスト失敗/);
  assert.doesNotMatch(retriedContext, /完了済み|手で済ませた/);

  // 2) 通常の切り替え（持ち越し失敗が残っている状態）でも添わり、元の AI に戻すときは前のセッション ID が戻る
  store.chats.update(chat.id, { session_id: "cx-1" });
  store.events.add(chat.id, { type: "init", session_id: "cx-1" });
  store.events.add(chat.id, { type: "todo_snapshot", session_id: "cx-1", items: [{ id: null, content: "Codex 作業", status: "pending" }] });
  store.events.add(chat.id, { type: "result", status: "completed", session_id: "cx-1" });
  const back = await prepareAndCommitProviderSwitch(
    { store, uploads, requireIdle: () => {}, git },
    { chatId: chat.id, expectedProvider: "codex", target: "gemini", queueWasPaused: false },
  );
  assert.equal(back.chat.session_id, "ag-1");
  const forwardCtx = store.chatProviderHandoffs.get(chat.id)!.context;
  assert.match(forwardCtx, /前の AI（Codex）の未完了の ToDo:\n- \[未着手\] Codex 作業/);
  assert.match(forwardCtx, /前の作業でできなかった ToDo:\n- \[できなかった\] テスト失敗/);
});
