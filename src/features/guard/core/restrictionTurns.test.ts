import assert from "node:assert/strict";
import { test } from "vitest";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { setup, until } from "@/app/core/testing/testServer";
import { setupCore } from "@/app/core/testing/testCore";
import { RESTRICTION_RESTORED_NOTICE } from "./restrictionContext";

test("制限の途中変更が次の送信から実効反映され、AI への通知・計画モード往復・失敗・圧縮で正しく振る舞う", async () => {
  let failNext = false;
  const provider = new ScriptedProvider(async (params) => {
    if (failNext) {
      failNext = false;
      return { status: "failed", sessionId: params.resumeSessionId ?? "s1", error: "boom" };
    }
    return { status: "completed", sessionId: params.resumeSessionId ?? "s1", turns: 1, result: "ok" };
  });
  const { api, store, runner, project } = setup({ features: ["chat", "guard"], provider });

  // 1. 通常チャット（両方オン）: turnContext は null（0 トークン）
  const started = await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "最初" } });
  const chatId = started.body.id;
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[0].turnContext, null);
  assert.equal(provider.calls[0].sandboxOff, false);

  // 2. 途中で両方オフへ変更 → 次の送信から実効反映＆standingContext が渡る
  await api("PUT /api/chats/:chatId/restrictions", { params: { chatId }, body: { sandbox_enabled: false, edit_scope_enabled: false } });
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "オフ後1" } });
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[1].sandboxOff, true);
  assert.match(provider.calls[1].turnContext ?? "", /どちらもオフです/);

  // 同じ設定のまま次のターンでは standingContext を重複送信しない
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "オフ後2" } });
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[2].turnContext, null);

  // 3. 計画モードへ切替 → サンドボックスは一時的にオン保護＋planForcedSandbox 文脈、通常モードへ戻すと再びオフ
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "計画", options: { permission_mode: "plan" } } });
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[3].sandboxOff, false);
  assert.match(provider.calls[3].turnContext ?? "", /計画モードの間は一時的に/);

  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "通常へ戻す", options: { permission_mode: "default" } } });
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[4].sandboxOff, true);
  assert.match(provider.calls[4].turnContext ?? "", /どちらもオフです/);

  // 4. 両方オンへ戻す → 圧縮（キュー経由・チャット欄 /compact の両方）では送らず、失敗時は次も再送、完了後はもう送らない
  await api("PUT /api/chats/:chatId/restrictions", { params: { chatId }, body: { sandbox_enabled: true, edit_scope_enabled: true } });
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "/compact" } });
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[5].turnContext, null);
  assert.equal(store.events.pendingRestrictionChange(chatId), true);

  // キュー経由の圧縮でも送らず未通知のまま残る
  await api("POST /api/chats/:chatId/queue", { params: { chatId }, body: { commands: [{ op: "add_action", action: "compact", after: null }] } });
  await api("POST /api/chats/:chatId/queue/send", { params: { chatId }, body: { mode: "in_order" } });
  await until(() => !runner.isBusy(chatId) && provider.calls.length === 7);
  assert.equal(provider.calls[6].turnContext, null);
  assert.equal(store.events.pendingRestrictionChange(chatId), true);

  failNext = true;
  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "失敗する回" } });
  await until(() => store.chats.get(chatId)?.status === "failed");
  assert.equal(provider.calls[7].sandboxOff, false);
  assert.equal(provider.calls[7].turnContext, RESTRICTION_RESTORED_NOTICE);
  // 失敗したので未通知のまま残る
  assert.equal(store.events.pendingRestrictionChange(chatId), true);

  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "再試行で完了" } });
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[8].turnContext, RESTRICTION_RESTORED_NOTICE);
  assert.equal(store.events.pendingRestrictionChange(chatId), false);

  await api("POST /api/chats/:chatId/messages", { params: { chatId }, body: { text: "その次" } });
  await until(() => store.chats.get(chatId)?.status === "completed");
  assert.equal(provider.calls[9].turnContext, null);
});

test("［AI で整える］チャットと writeScope の切り替え（オフで null、オンで有効）", async () => {
  const provider = new ScriptedProvider(async (params) => ({ status: "completed", sessionId: params.resumeSessionId ?? "s-g", turns: 1, result: "ok" }));
  const { store, runner, project, gateMaterials } = setupCore(provider);

  const untracked = await runner.start({ projectId: project.id, prompt: "整えて", untrackedOnly: true, sandboxEnabled: false, editScopeEnabled: false });
  await until(() => store.chats.get(untracked.id)?.status === "completed");
  assert.equal(provider.calls[0].sandboxOff, false);
  assert.equal(gateMaterials[0].untrackedOnly, true);
  assert.equal(provider.calls[0].turnContext, null);

  const normal = await runner.start({ projectId: project.id, prompt: "通常", sandboxEnabled: false, editScopeEnabled: false });
  await until(() => store.chats.get(normal.id)?.status === "completed");
  assert.equal(gateMaterials[1].writeScope, null);

  store.chats.writeRestrictions(normal.id, { sandbox_enabled: true, edit_scope_enabled: true });
  await runner.message(normal.id, { text: "オン後" });
  await until(() => store.chats.get(normal.id)?.status === "completed");
  const ws2 = gateMaterials[2].writeScope;
  assert.ok(ws2);
  // 「このチャットでは許可」したファイルが、編集先制限のオン → オフ → オン往復後も維持される
  ws2.allowed.add("/tmp/allowed-once.txt");

  store.chats.writeRestrictions(normal.id, { sandbox_enabled: true, edit_scope_enabled: false });
  await runner.message(normal.id, { text: "一時オフ" });
  await until(() => store.chats.get(normal.id)?.status === "completed");
  assert.equal(gateMaterials[3].writeScope, null);

  store.chats.writeRestrictions(normal.id, { sandbox_enabled: true, edit_scope_enabled: true });
  await runner.message(normal.id, { text: "再びオン" });
  await until(() => store.chats.get(normal.id)?.status === "completed");
  const ws4 = gateMaterials[4].writeScope;
  assert.ok(ws4);
  assert.equal(ws4.allowed.has("/tmp/allowed-once.txt"), true);
});

test("分岐・巻き戻し・会話を引き継ぐ子チャットでもオン復旧の通知が AI へ確実に届く", async () => {
  const provider = new ScriptedProvider(async (params) => ({ status: "completed", sessionId: params.resumeSessionId ?? "s-main", turns: 1, result: "ok" }));
  const { api, store, project } = setup({ features: ["chat", "childChats", "guard"], provider });

  // 親をオフで作って 1 ターン完了させる
  const parentRes = await api("POST /api/projects/:projectId/chats", {
    params: { projectId: project.id },
    body: { text: "ターン1", sandbox_enabled: false, edit_scope_enabled: false },
  });
  const parentId = parentRes.body.id;
  await until(() => store.chats.get(parentId)?.status === "completed");
  const result1 = store.events.list(parentId).find((e) => e.type === "result")!;

  // 会話を引き継ぐ子チャット（オン）: 親と制限が違うので最初のお知らせに restrictions_changed が付き、AI へ届く
  const beforeChildCalls = provider.calls.length;
  const childRes = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parentId },
    body: { text: "子で質問", inherit: true, sandbox_enabled: true, edit_scope_enabled: true },
  });
  await until(() => store.chats.get(childRes.body.id)?.status === "completed");
  const childNotice = store.events.list(childRes.body.id).find((e) => e.type === "notice")!;
  assert.equal(childNotice.data.restrictions_changed, true);
  assert.match(provider.calls[beforeChildCalls].turnContext ?? "", /どちらもオンになりました/);

  // 引き継いで開く（openOnly）でも同様に restrictions_changed が付く
  const openedRes = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parentId },
    body: { text: "", inherit: true, sandbox_enabled: true, edit_scope_enabled: true },
  });
  const openedNotice = store.events.list(openedRes.body.id).find((e) => e.type === "notice")!;
  assert.equal(openedNotice.data.restrictions_changed, true);
  assert.equal(store.events.pendingRestrictionChange(openedRes.body.id), true);

  // 親を 2 ターン目（まだオフ）→ その後に両方オンへ変更 → ターン 1 の終わりから分岐
  await api("POST /api/chats/:chatId/messages", { params: { chatId: parentId }, body: { text: "ターン2" } });
  await until(() => store.chats.get(parentId)?.status === "completed");
  const user2 = store.events.list(parentId).filter((e) => e.type === "user")[1];
  await api("PUT /api/chats/:chatId/restrictions", { params: { chatId: parentId }, body: { sandbox_enabled: true, edit_scope_enabled: true } });

  // 分岐: result1 より後に変更 notice があるので、分岐先 notice に restrictions_changed が引き継がれる
  const forkedRes = await api("POST /api/chats/:chatId/fork", { params: { chatId: parentId }, body: { event_id: result1.id } });
  const forkedId = forkedRes.body.id;
  assert.equal(store.events.pendingRestrictionChange(forkedId), true);
  const beforeForkCall = provider.calls.length;
  await api("POST /api/chats/:chatId/messages", { params: { chatId: forkedId }, body: { text: "分岐先" } });
  await until(() => store.chats.get(forkedId)?.status === "completed");
  assert.match(provider.calls[beforeForkCall].turnContext ?? "", /どちらもオンになりました/);

  // 巻き戻し: 親の user2 以降（変更 notice を含む）を消して送り直しても、巻き戻し notice に restrictions_changed が引き継がれ AI へ届く
  const beforeRewindCall = provider.calls.length;
  await api("POST /api/chats/:chatId/rewind", { params: { chatId: parentId }, body: { event_id: user2.id, text: "巻き戻し送り直し" } });
  await until(() => store.chats.get(parentId)?.status === "completed");
  const rewindNotice = store.events.list(parentId).filter((e) => e.type === "notice").at(-1)!;
  assert.equal(rewindNotice.data.restrictions_changed, true);
  assert.match(provider.calls[beforeRewindCall].turnContext ?? "", /どちらもオンになりました/);
});

test("再起動（StandingMemory が空の状態）でも未通知の restrictions_changed から AI へ届く", async () => {
  const provider = new ScriptedProvider(async (params) => ({ status: "completed", sessionId: params.resumeSessionId ?? "s-reboot", turns: 1, result: "ok" }));
  let savedChatId = 0;
  const { store, runner } = setupCore(provider, {}, (s, p) => {
    const c = s.chats.create({ project_id: p.id, provider: "claude", title: "再起動", status: "completed", sandbox_enabled: true, edit_scope_enabled: true });
    s.chats.update(c.id, { session_id: "s-reboot" });
    s.events.add(c.id, { type: "user", text: "前", message_uuid: "u-prev" });
    s.events.add(c.id, { type: "result", status: "completed", session_id: "s-reboot" });
    s.events.add(c.id, { type: "notice", message: "コマンドのサンドボックスをオンにしました（次の送信から反映されます）", restrictions_changed: true });
    savedChatId = c.id;
    return [];
  });
  assert.equal(store.events.pendingRestrictionChange(savedChatId), true);
  await runner.message(savedChatId, { text: "再起動後" });
  await until(() => store.chats.get(savedChatId)?.status === "completed");
  assert.equal(provider.calls[0].turnContext, RESTRICTION_RESTORED_NOTICE);
  assert.equal(store.events.pendingRestrictionChange(savedChatId), false);
});

test("親チャットに未通知の制限変更がある状態で会話を引き継ぐ子チャットを作ると、オン復旧通知を引き継ぐ", async () => {
  const provider = new ScriptedProvider(async (params) => ({ status: "completed", sessionId: params.resumeSessionId ?? "s-parent", turns: 1, result: "ok" }));
  const { api, store, project } = setup({ features: ["chat", "childChats", "guard"], provider });

  // 親をオフで 1 ターン完了させた直後に両方オンへ変更（まだ完了ターンなし）
  const parentRes = await api("POST /api/projects/:projectId/chats", {
    params: { projectId: project.id },
    body: { text: "オフで実行", sandbox_enabled: false, edit_scope_enabled: false },
  });
  const parentId = parentRes.body.id;
  await until(() => store.chats.get(parentId)?.status === "completed");
  await api("PUT /api/chats/:chatId/restrictions", { params: { chatId: parentId }, body: { sandbox_enabled: true, edit_scope_enabled: true } });
  assert.equal(store.events.pendingRestrictionChange(parentId), true);

  // 親と子の現在値はどちらもオンだが、引き継ぐ会話はオフ時代のため通知を引き継ぐ（通常送信）
  const beforeSend = provider.calls.length;
  const childRes = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parentId },
    body: { text: "オンの子チャット", inherit: true, sandbox_enabled: true, edit_scope_enabled: true },
  });
  await until(() => store.chats.get(childRes.body.id)?.status === "completed");
  assert.equal(store.events.list(childRes.body.id).find((e) => e.type === "notice")?.data.restrictions_changed, true);
  assert.match(provider.calls[beforeSend].turnContext ?? "", /どちらもオンになりました/);

  // 引き継いで開く（openOnly）でも同様に未通知フラグを引き継ぐ
  const openedRes = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parentId },
    body: { text: "", inherit: true, sandbox_enabled: true, edit_scope_enabled: true },
  });
  assert.equal(store.events.list(openedRes.body.id).find((e) => e.type === "notice")?.data.restrictions_changed, true);
  assert.equal(store.events.pendingRestrictionChange(openedRes.body.id), true);
});

test("［AI で整える］親と別 AI（otherAi）の子チャットでは restrictions_changed を誤通知しない", async () => {
  const provider = new ScriptedProvider(async (params) => ({ status: "completed", sessionId: params.resumeSessionId ?? "s-no-false", turns: 1, result: "ok" }));
  const { api, store, runner, project } = setup({ features: ["chat", "childChats", "guard"], provider });

  // 親が untracked_only: true（DB 上はオフでも実効は強制オン）→ 子が両方オンでも実効差がないため誤通知しない
  const untrackedParent = await runner.start({
    projectId: project.id,
    prompt: "整えて",
    untrackedOnly: true,
    sandboxEnabled: false,
    editScopeEnabled: false,
  });
  await until(() => store.chats.get(untrackedParent.id)?.status === "completed");
  const beforeUntrackedChild = provider.calls.length;
  const untrackedChild = await api("POST /api/chats/:chatId/children", {
    params: { chatId: untrackedParent.id },
    body: { text: "整え後の子", inherit: true, sandbox_enabled: true, edit_scope_enabled: true },
  });
  await until(() => store.chats.get(untrackedChild.body.id)?.status === "completed");
  assert.equal(store.events.list(untrackedChild.body.id).find((e) => e.type === "notice")?.data.restrictions_changed, undefined);
  assert.equal(store.events.pendingRestrictionChange(untrackedChild.body.id), false);
  assert.doesNotMatch(provider.calls[beforeUntrackedChild].turnContext ?? "", /どちらもオンになりました|サンドボックス|編集先の制限/);

  // 親が制限オフでも、別 AI（otherAi）の子チャットは会話を引き継がないため誤通知しない
  const offParent = await api("POST /api/projects/:projectId/chats", {
    params: { projectId: project.id },
    body: { text: "オフ親", sandbox_enabled: false, edit_scope_enabled: false },
  });
  await until(() => store.chats.get(offParent.body.id)?.status === "completed");
  const beforeOtherAi = provider.calls.length;
  const otherAiChild = await api("POST /api/chats/:chatId/children", {
    params: { chatId: offParent.body.id },
    body: { text: "別 AI 子", inherit: true, provider: "codex", sandbox_enabled: true, edit_scope_enabled: true },
  });
  await until(() => store.chats.get(otherAiChild.body.id)?.status === "completed");
  assert.equal(store.events.list(otherAiChild.body.id).find((e) => e.type === "notice")?.data.restrictions_changed, undefined);
  assert.equal(store.events.pendingRestrictionChange(otherAiChild.body.id), false);
  assert.doesNotMatch(provider.calls[beforeOtherAi].turnContext ?? "", /どちらもオンになりました|サンドボックス|編集先の制限/);
});
