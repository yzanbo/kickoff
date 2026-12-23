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

test("メニューバーの材料: 作業中・回答待ち・未読・失敗のチャットだけを、アーカイブしていないプロジェクトの分だけ渡す（共通が先頭）", () => {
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
  // 読んだあとに残った失敗: 一覧には失敗で載り、隅には出さない
  chat("読んだ失敗", { status: "failed" });
  // 確認した失敗は既読なので載せない
  const acknowledged = chat("確認した失敗", { status: "failed" });
  store.chats.update(acknowledged.id, { failure_handling: "acknowledged" });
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
    snapshot.chats.map((c) => [c.title, c.column, c.corner]).sort(),
    [
      ["作業中", "running", "running"],
      ["共通の未読", "unread", "unread"],
      ["回答待ち", "needs_input", "needs_input"],
      ["失敗", "failed", "unread"],
      ["読んだ失敗", "failed", null],
    ].sort(),
  );
  assert.equal(snapshot.chats.find((c) => c.id === running.id)?.projectId, project.id);
  assert.deepEqual(snapshot.prefs, { counts: ["running", "needs_input", "unread"], order: "status" });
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

test("メニューバーの材料: プロジェクトはサイドバーと同じく、グループの見出しの順・中は固定したものが先。グループを並べ替えると知らせる", async () => {
  const { store, project, clock, menubar, api } = withMenubar();
  const add = (name: string) => store.projects.create({ name, repo_path: `/tmp/kickoff-${name}`, provider: "claude" });
  const [work, pinned] = [add("work"), add("pinned")];
  store.projects.update(pinned.id, { pinned: true });
  const group = (await api("POST /api/project-groups", { body: { name: "仕事", project_id: work.id } })).body;
  const names = (s: MenubarSnapshot) => s.projects.map((p) => p.name);
  assert.deepEqual(names(menubar.snapshot()), ["work", "pinned", project.name]);
  const seen: string[][] = [];
  menubar.onChange((s) => seen.push(names(s)));
  await api("PUT /api/project-groups/order", { body: { order: [null, group.id] } });
  clock.advance(MENUBAR_SETTLE_MS);
  assert.deepEqual(seen, [["pinned", project.name, "work"]]);
});
