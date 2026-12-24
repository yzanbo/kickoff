import assert from "node:assert/strict";
import { test } from "vitest";
import type { Route } from "@/foundation/ui/navigation/router";
import { isDraftSelected } from "./useDraftSelected";

const chats: Route = { name: "project", id: 1, tab: "chats" };
const draft = { projectId: 1, panel: "kanban:1", showing: true };

test("isDraftSelected: そのプロジェクトのチャットの画面で、表示中のタブの下書きだけが選択中", () => {
  assert.equal(isDraftSelected(draft, chats), true);
  assert.equal(isDraftSelected({ ...draft, showing: false }, chats), false);
});

test("isDraftSelected: 欄で表示中のままでも、ボード・ほかのプロジェクト・プロジェクトの外の画面にいる間は選択中にしない", () => {
  const elsewhere: Route[] = [
    { name: "project", id: 1, tab: "board" },
    { name: "project", id: 2, tab: "chats" },
    { name: "newChat", projectId: 1 },
    { name: "allView", id: "all" },
  ];
  for (const route of elsewhere) assert.equal(isDraftSelected(draft, route), false, JSON.stringify(route));
});

test("isDraftSelected: ほかの欄（右の欄・チャットの別ウィンドウ）のタブは、そのプロジェクトの画面にいても選択中にしない", () => {
  assert.equal(isDraftSelected({ ...draft, panel: "cwin:1:a" }, chats), false);
  assert.equal(isDraftSelected({ ...draft, panel: "kanban:2" }, chats), false);
});
