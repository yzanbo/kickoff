import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { Project } from "@shared/projects/types";
import { deferred } from "@shared/foundation/testing/async";
import { EMPTY_GROUP_LAYOUT } from "@shared/projects/groups";
import { makeProject } from "@shared/projects/testing";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { archivedProjects, recentOrder, saveProjectGroupOrder, saveProjectOrder } from "./projectOrder";
import { storage } from "./storage";

installMemoryStorage();

const project = (id: number, patch: Partial<Project> = {}) => makeProject(id, { name: `p${id}`, created_at: `2026-01-0${id}T00:00:00Z`, ...patch });

test("recentOrder: 固定したものが先、そのあとチャット（アーカイブしたものを除く）が最後に動いた順。チャットがなければ作った時刻", () => {
  const projects = [project(1), project(2), project(3, { pinned: true }), project(4)];
  const chat = (projectId: number, active_at: string, archived = false) => ({ project_id: projectId, active_at, archived_at: archived ? "x" : null });
  // 店の一覧と同じく、最後に動いた順に並べて渡す
  const chats = [chat(2, "2026-03-09", true), chat(1, "2026-03-05"), chat(3, "2026-03-01"), chat(2, "2026-01-01")];
  assert.deepEqual(
    recentOrder(projects, EMPTY_GROUP_LAYOUT, chats).map((p) => p.id),
    [3, 1, 4, 2],
  );
});

test("archivedProjects: しまったものだけを名前順に", () => {
  const projects = [project(1, { name: "b", archived_at: "x" }), project(2, { name: "a" }), project(3, { name: "a", archived_at: "x" })];
  assert.deepEqual(
    archivedProjects(projects).map((p) => p.id),
    [3, 1],
  );
});

test("recentOrder: 最近動いた順でも共通が先頭（共通のチャットが古くても）", () => {
  const projects = [project(1), project(2, { kind: "common" }), project(3, { pinned: true })];
  const chats = [{ project_id: 1, active_at: "2026-03-09", archived_at: null }, { project_id: 2, active_at: "2026-01-01", archived_at: null }];
  assert.deepEqual(
    recentOrder(projects, EMPTY_GROUP_LAYOUT, chats).map((p) => p.id),
    [2, 3, 1],
  );
});

test("archivedProjects: しまえるのは利用者のプロジェクトだけ（共通は入れない）", () => {
  const projects = [project(1), project(2, { kind: "common", archived_at: "x" }), project(3, { archived_at: "x" })];
  assert.deepEqual(
    archivedProjects(projects).map((p) => p.id),
    [3],
  );
});

test("saveProjectOrder: 並びと所属を保存できてから、並び順を「手動」にする", async () => {
  const sent: unknown[] = [];
  const answer = deferred<Response>();
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return answer.promise;
  });
  writeSetting(storage.settings.listOrder, "recent");
  const body = { ids: [2, 1], moved: { id: 2, group_id: 5 } };
  const saving = saveProjectOrder(body);
  assert.deepEqual(sent, [body]);
  assert.equal(readSetting(storage.settings.listOrder), "recent");
  answer.resolve(Response.json([]));
  await saving;
  assert.equal(readSetting(storage.settings.listOrder), "manual");
});

test("saveProjectOrder: 保存に失敗したら、並び順を変えずにお知らせを出す（投げない）", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error: "保存できない" }, { status: 500 })));
  const asked = answerConfirm(null);
  writeSetting(storage.settings.listOrder, "recent");
  await saveProjectOrder({ ids: [2, 1], moved: { id: 2, group_id: null } });
  assert.equal(readSetting(storage.settings.listOrder), "recent");
  assert.deepEqual(
    asked.map((a) => a.title),
    ["プロジェクトを並べ替えられませんでした"],
  );
});

test("saveProjectGroupOrder: グループの見出しの並び（null は No Project Group）を保存し、失敗したらお知らせを出す（投げない）", async () => {
  const sent: unknown[] = [];
  const answers = [Response.json(EMPTY_GROUP_LAYOUT), Response.json({ error: "保存できない" }, { status: 500 })];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push([url, JSON.parse(String(init.body))]);
    return Promise.resolve(answers.shift());
  });
  const asked = answerConfirm(null);
  await saveProjectGroupOrder([2, null, 1]);
  assert.deepEqual(sent, [["/api/project-groups/order", { order: [2, null, 1] }]]);
  assert.equal(asked.length, 0);
  await saveProjectGroupOrder([1, null, 2]);
  assert.deepEqual(
    asked.map((a) => [a.title, a.message]),
    [["プロジェクトのグループを並べ替えられませんでした", "保存できない"]],
  );
});
