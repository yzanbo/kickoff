// メニューバーの材料: 組み立てたコアの店から作り、変わったときだけ（まとめてから）知らせる
import assert from "node:assert/strict";
import { test } from "vitest";
import type { MenubarSnapshot } from "@shared/notifications/menubar";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { setup } from "@/app/core/testing/testServer";
import { MENUBAR_SETTLE_MS } from "./menubar";

function withMenubar() {
  const clock = manualClock();
  const ctx = setup({ features: ["notifications", "chat", "settings"], clock });
  const chat = (title: string, patch: { status?: "running" | "completed" | "failed"; project_id?: number } = {}) =>
    ctx.store.chats.create({ project_id: patch.project_id ?? ctx.project.id, provider: "claude", title, status: patch.status ?? "completed" });
  return { ...ctx, clock, chat, menubar: ctx.notifications.menubar };
}

test("メニューバーの材料: 作業中・回答待ち・未読のチャットだけを、アーカイブしていないプロジェクトの分だけ渡す（共通が先頭）", () => {
  const { store, project, approvals, chat, menubar } = withMenubar();
  const common = store.projects.create({ name: "共通", repo_path: "/tmp/kickoff-common", provider: "claude", kind: "common" });
  const archivedProject = store.projects.create({ name: "しまった", repo_path: "/tmp/kickoff-archived", provider: "claude" });
  store.projects.update(archivedProject.id, { archived_at: "2026-01-01T00:00:00.000Z" });
  const running = chat("作業中", { status: "running" });
  const waiting = chat("回答待ち", { status: "running" });
  approvals.request({ chatId: waiting.id, projectId: project.id }, { kind: "permission", toolName: "Bash", input: {}, canRemember: false }, new AbortController().signal);
  const unread = chat("共通の未読", { project_id: common.id });
  store.chats.setUnread(unread.id, true);
  const failed = chat("失敗", { status: "failed" });
  store.chats.setUnread(failed.id, true);
  chat("既読");
  const archivedChat = chat("アーカイブ", { status: "running" });
  store.chats.archive(archivedChat.id, true);
  chat("しまったプロジェクト", { status: "running", project_id: archivedProject.id });

  const snapshot = menubar.snapshot();
  assert.deepEqual(snapshot.projects, [
    { id: common.id, name: "共通", common: true },
    { id: project.id, name: project.name, common: false },
  ]);
  assert.deepEqual(
    snapshot.chats.map((c) => [c.title, c.column]).sort(),
    [
      ["作業中", "running"],
      ["共通の未読", "unread"],
      ["回答待ち", "needs_input"],
      ["失敗", "unread"],
    ].sort(),
  );
  assert.equal(snapshot.chats.find((c) => c.id === running.id)?.projectId, project.id);
  assert.deepEqual(snapshot.prefs, { counts: ["running", "unread", "needs_input"], order: "status" });
});

test("メニューバーの材料: 知らせをまとめてから作り直し、前と同じなら知らせない。設定の変更も届く", async () => {
  const { store, chat, clock, menubar, call } = withMenubar();
  const target = chat("調査");
  const got: MenubarSnapshot[] = [];
  menubar.onChange((s) => got.push(s));
  store.chats.update(target.id, { status: "running" });
  store.chats.update(target.id, { title: "調査 2" });
  await clock.advance(MENUBAR_SETTLE_MS);
  assert.equal(got.length, 1);
  assert.deepEqual(got[0].chats.map((c) => [c.title, c.column]), [["調査 2", "running"]]);

  // 一覧に出ないチャットの書き換えは、材料が同じなので知らせない
  const other = chat("既読");
  store.chats.update(other.id, { title: "既読 2" });
  await clock.advance(MENUBAR_SETTLE_MS);
  assert.equal(got.length, 1);

  assert.equal((await call("PUT", "/api/settings", { menubar_order: "project", menubar_counts: ["unread"] })).status, 200);
  await clock.advance(MENUBAR_SETTLE_MS);
  assert.equal(got.length, 2);
  assert.deepEqual(got[1].prefs, { counts: ["unread"], order: "project" });
});
