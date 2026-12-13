// palette の AI のツールに chat が渡す、頼んだチャットの所（プロジェクトを確かめて入れる）と画面への頼み方
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { testStore } from "@/app/core/testing/testStore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { paletteChats } from "./paletteChats";

test("paletteChats: 所にチャットのプロジェクトと作業場所を入れ、頼みには家系を添える。プロジェクトがなければ所も頼みも断る", () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  const base = { project_id: project.id, provider: "claude" as const, status: "completed" as const, model: null, effort: null, permission_mode: "default" as const, fast_mode: false, group_id: null, parent_event_id: null, note_path: null };
  const root = store.chats.create({ ...base, title: "根", worktree_path: null, parent_chat_id: null });
  const child = store.chats.create({ ...base, title: "子", worktree_path: "/wt/a", parent_chat_id: root.id });
  const published: BusEvent[] = [];
  const chats = paletteChats(store, (e) => published.push(e));
  assert.deepEqual(chats.place(root.id), { project: store.projects.get(project.id), projectId: project.id, worktree: null, workdir: project.repo_path, common: false });
  const { project: own, ...place } = chats.place(child.id);
  assert.equal(own.id, project.id);
  assert.deepEqual(place, { projectId: project.id, worktree: "/wt/a", workdir: "/wt/a", common: false });
  const request = { kind: "settings" as const, project_id: null, section: "display", item: null };
  chats.open(child.id, request);
  const e = published[0];
  assert.ok(e.type === "open_view" && e.request.kind === "settings");
  assert.deepEqual(
    e.request.lineage.map((c) => c.id),
    [root.id, child.id],
  );
  // プロジェクトをゴミ箱に入れたら、画面の中の 1 件の持ち主に渡す前にここで断る（持ち主はプロジェクトを引き直さない）
  store.projects.setTrashed(project.id, "2026-12-13T00:00:00.000Z");
  assert.throws(() => chats.place(root.id), /このチャットのプロジェクトが見つかりません/);
  assert.throws(() => chats.open(root.id, request), /このチャットのプロジェクトが見つかりません/);
  assert.equal(published.length, 1);
});
