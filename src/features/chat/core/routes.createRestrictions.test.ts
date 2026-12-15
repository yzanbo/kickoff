import assert from "node:assert/strict";
import { test } from "vitest";
import { DEVICE_FORBIDDEN } from "@shared/foundation/api/deviceRefusals";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { setup, until } from "@/app/core/testing/testServer";

const DEVICE_TOKEN = "d".repeat(43);
const DEVICE = { authorization: `Bearer ${DEVICE_TOKEN}` };

function setupWithDevice() {
  const ctx = setup();
  ctx.store.settings.update({ mobile_enabled: true });
  ctx.store.devices.create("Pixel 8", DEVICE_TOKEN);
  return ctx;
}

test("POST /api/projects/:projectId/chats: ローカルからの個別指定・省略時アプリ既定・外部端末 403・共通 409・未対応 AI 400/201", async () => {
  const { app, api, call, store, project } = setupWithDevice();
  // アプリ既定をオンにした状態で、ローカルから個別オフを指定できる
  const created = await api("POST /api/projects/:projectId/chats", {
    params: { projectId: project.id },
    body: { text: "個別オフ", sandbox_enabled: false, edit_scope_enabled: false },
  });
  assert.equal(created.status, 201);
  await until(() => store.chats.get(created.body.id)?.status === "completed");
  assert.equal(created.body.sandbox_enabled, false);
  assert.equal(created.body.edit_scope_enabled, false);

  // 項目を省いたときはアプリ既定を使う
  store.settings.update({ sandbox_enabled_by_default: false, edit_scope_enabled_by_default: true });
  const defaulted = await api("POST /api/projects/:projectId/chats", {
    params: { projectId: project.id },
    body: { text: "既定" },
  });
  assert.equal(defaulted.status, 201);
  await until(() => store.chats.get(defaulted.body.id)?.status === "completed");
  assert.equal(defaulted.body.sandbox_enabled, false);
  assert.equal(defaulted.body.edit_scope_enabled, true);

  // 外部端末から制限項目を渡すと 403（new_worktree_branch があってもワークツリーもブランチも作らずに弾く）
  const { git } = gitRepo({ dir: project.repo_path, files: { "README.md": "hello\n" } });
  const beforeWorktrees = git("worktree", "list", "--porcelain");
  const deviceDenied = await app.request(`/api/projects/${project.id}/chats`, {
    method: "POST",
    headers: { ...DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ text: "端末からオフ", new_worktree_branch: "should-not-exist", sandbox_enabled: false }),
  });
  assert.equal(deviceDenied.status, 403);
  assert.equal(((await deviceDenied.json()) as { code: string }).code, DEVICE_FORBIDDEN);
  assert.equal(git("branch", "--list", "should-not-exist").trim(), "");
  assert.equal(git("worktree", "list", "--porcelain"), beforeWorktrees);

  // 外部端末でも制限項目を省けば 201 で作成できる
  const deviceOk = await app.request(`/api/projects/${project.id}/chats`, {
    method: "POST",
    headers: { ...DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ text: "端末から通常作成" }),
  });
  assert.equal(deviceOk.status, 201);
  const deviceChat = (await deviceOk.json()) as { id: number };
  await until(() => store.chats.get(deviceChat.id)?.status === "completed");

  // 共通プロジェクトでオフ指定は 409、オン明示は 201
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  assert.equal((await call("POST", `/api/projects/${common.id}/chats`, { text: "共通オフ", sandbox_enabled: false })).status, 409);
  assert.equal((await call("POST", `/api/projects/${common.id}/chats`, { text: "共通編集オフ", edit_scope_enabled: false })).status, 409);
  const commonOn = await api("POST /api/projects/:projectId/chats", {
    params: { projectId: common.id },
    body: { text: "共通オン明示", sandbox_enabled: true, edit_scope_enabled: true },
  });
  assert.equal(commonOn.status, 201);
  await until(() => store.chats.get(commonOn.body.id)?.status === "completed");

  // sandbox_off 未対応 AI（cursor）: false は 400、true 明示は 201
  store.settings.update({ sandbox_enabled_by_default: false });
  const unsupportedOff = await call("POST", `/api/projects/${project.id}/chats`, { text: "未対応オフ", provider: "cursor", sandbox_enabled: false });
  assert.equal(unsupportedOff.status, 400);
  const unsupportedOn = await api("POST /api/projects/:projectId/chats", {
    params: { projectId: project.id },
    body: { text: "未対応オン明示", provider: "cursor", sandbox_enabled: true },
  });
  assert.equal(unsupportedOn.status, 201);
  assert.equal(unsupportedOn.body.sandbox_enabled, true);
  await until(() => store.chats.get(unsupportedOn.body.id)?.status === "completed");
});

test("POST /api/chats/:chatId/children: 通常送信・引き継いで開く(openOnly)での制限指定と外部端末 403・共通 409・未対応 AI 400", async () => {
  const { app, api, call, store, project } = setupWithDevice();
  const parent = await api("POST /api/projects/:projectId/chats", { params: { projectId: project.id }, body: { text: "親" } });
  await until(() => store.chats.get(parent.body.id)?.status === "completed");

  // 通常送信で制限指定
  const child = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parent.body.id },
    body: { text: "子チャット", inherit: true, sandbox_enabled: false, edit_scope_enabled: false },
  });
  assert.equal(child.status, 201);
  assert.equal(child.body.sandbox_enabled, false);
  assert.equal(child.body.edit_scope_enabled, false);
  await until(() => store.chats.get(child.body.id)?.status === "completed");

  // 引き継いで開く（openOnly: text 空）でも制限指定が反映される
  const opened = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parent.body.id },
    body: { text: "", inherit: true, sandbox_enabled: false, edit_scope_enabled: true },
  });
  assert.equal(opened.status, 201);
  assert.equal(opened.body.sandbox_enabled, false);
  assert.equal(opened.body.edit_scope_enabled, true);

  // 項目を省いたときはアプリ既定（親の値ではなく既定値）
  store.settings.update({ sandbox_enabled_by_default: false, edit_scope_enabled_by_default: true });
  const childDefault = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parent.body.id },
    body: { text: "既定子", inherit: false },
  });
  assert.equal(childDefault.status, 201);
  assert.equal(childDefault.body.sandbox_enabled, false);
  assert.equal(childDefault.body.edit_scope_enabled, true);
  await until(() => store.chats.get(childDefault.body.id)?.status === "completed");

  // 外部端末から制限項目を渡すと 403、省けば 201
  const deviceDenied = await app.request(`/api/chats/${parent.body.id}/children`, {
    method: "POST",
    headers: { ...DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ text: "端末子", inherit: false, sandbox_enabled: true }),
  });
  assert.equal(deviceDenied.status, 403);
  assert.equal(((await deviceDenied.json()) as { code: string }).code, DEVICE_FORBIDDEN);

  const deviceOk = await app.request(`/api/chats/${parent.body.id}/children`, {
    method: "POST",
    headers: { ...DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ text: "端末子 OK", inherit: false }),
  });
  assert.equal(deviceOk.status, 201);
  const dc = (await deviceOk.json()) as { id: number };
  await until(() => store.chats.get(dc.id)?.status === "completed");

  // 未対応 AI（cursor）: false は 400、true 明示は 201
  const unsupported = await call("POST", `/api/chats/${parent.body.id}/children`, { text: "未対応", inherit: false, provider: "cursor", sandbox_enabled: false });
  assert.equal(unsupported.status, 400);
  const unsupportedOn = await api("POST /api/chats/:chatId/children", {
    params: { chatId: parent.body.id },
    body: { text: "未対応オン明示", inherit: false, provider: "cursor", sandbox_enabled: true },
  });
  assert.equal(unsupportedOn.status, 201);
  assert.equal(unsupportedOn.body.sandbox_enabled, true);
  await until(() => store.chats.get(unsupportedOn.body.id)?.status === "completed");

  // 共通プロジェクトの子チャットでオフ指定は 409
  const common = store.projects.create({ name: "共通", repo_path: `${project.repo_path}-common-child`, provider: "claude", kind: "common" });
  const commonParent = store.chats.create({ project_id: common.id, provider: "claude", title: "共通親", status: "completed" });
  assert.equal((await call("POST", `/api/chats/${commonParent.id}/children`, { text: "共通子オフ", inherit: false, sandbox_enabled: false })).status, 409);
});

test("POST /api/projects/:projectId/note/chat: ノートチャット作成時の制限指定と外部端末 403・共通 409", async () => {
  const { app, api, call, store, project } = setupWithDevice();
  await api("POST /api/projects/:projectId/notes", { params: { projectId: project.id }, body: { path: "memo.md", content: "# メモ" } });
  await api("POST /api/projects/:projectId/notes", { params: { projectId: project.id }, body: { path: "device.md", content: "# 端末" } });

  // 外部端末から制限指定は 403
  const deviceDenied = await app.request(`/api/projects/${project.id}/note/chat`, {
    method: "POST",
    headers: { ...DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ path: "memo.md", text: "要約", sandbox_enabled: false }),
  });
  assert.equal(deviceDenied.status, 403);
  assert.equal(((await deviceDenied.json()) as { code: string }).code, DEVICE_FORBIDDEN);

  // ホストから個別オフを指定して作成できる
  const created = await api("POST /api/projects/:projectId/note/chat", {
    params: { projectId: project.id },
    body: { path: "memo.md", text: "要約", sandbox_enabled: false, edit_scope_enabled: false },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.sandbox_enabled, false);
  assert.equal(created.body.edit_scope_enabled, false);
  await until(() => store.chats.get(created.body.id)?.status === "completed");

  // 外部端末でも項目を省けば 201
  const deviceOk = await app.request(`/api/projects/${project.id}/note/chat`, {
    method: "POST",
    headers: { ...DEVICE, "content-type": "application/json" },
    body: JSON.stringify({ path: "device.md", text: "要約" }),
  });
  assert.equal(deviceOk.status, 201);
  const dn = (await deviceOk.json()) as { id: number };
  await until(() => store.chats.get(dn.id)?.status === "completed");

  // 共通プロジェクトでオフ指定は 409
  const common = store.projects.create({ name: "共通", repo_path: `${project.repo_path}-common-note`, provider: "claude", kind: "common" });
  assert.equal((await call("POST", `/api/projects/${common.id}/note/chat`, { path: "any.md", text: "要約", edit_scope_enabled: false })).status, 409);

  // sandbox_off 未対応 AI（cursor）のプロジェクト: false は 400、true 明示は 201
  const cursorProject = store.projects.create({ name: "Cursor", repo_path: tempDir(), provider: "cursor" });
  await api("POST /api/projects/:projectId/notes", { params: { projectId: cursorProject.id }, body: { path: "cursor.md", content: "# Cursor" } });
  const unsupportedNoteOff = await call("POST", `/api/projects/${cursorProject.id}/note/chat`, { path: "cursor.md", text: "要約", sandbox_enabled: false });
  assert.equal(unsupportedNoteOff.status, 400);
  const unsupportedNoteOn = await api("POST /api/projects/:projectId/note/chat", {
    params: { projectId: cursorProject.id },
    body: { path: "cursor.md", text: "要約", sandbox_enabled: true },
  });
  assert.equal(unsupportedNoteOn.status, 201);
  assert.equal(unsupportedNoteOn.body.sandbox_enabled, true);
  await until(() => store.chats.get(unsupportedNoteOn.body.id)?.status === "completed");
});
