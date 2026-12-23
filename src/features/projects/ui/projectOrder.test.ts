import assert from "node:assert/strict";
import { test } from "vitest";
import type { Project } from "@shared/projects/types";
import { EMPTY_GROUP_LAYOUT } from "@shared/projects/groups";
import { makeProject } from "@shared/projects/testing";
import { sidebarOrder } from "@shared/projects/order";
import { archivedProjects, recentOrder, reorderableIds } from "./projectOrder";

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

test("reorderableIds: 並べ替え（保存する並び）に共通を入れない", () => {
  const projects = sidebarOrder([project(1), project(2, { kind: "common" }), project(3, { pinned: true })], EMPTY_GROUP_LAYOUT);
  assert.deepEqual(reorderableIds(projects), [3, 1]);
});

test("archivedProjects: しまえるのは利用者のプロジェクトだけ（共通は入れない）", () => {
  const projects = [project(1), project(2, { kind: "common", archived_at: "x" }), project(3, { archived_at: "x" })];
  assert.deepEqual(
    archivedProjects(projects).map((p) => p.id),
    [3],
  );
});
