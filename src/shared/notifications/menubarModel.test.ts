import assert from "node:assert/strict";
import { test } from "vitest";
import { UNTITLED_CHAT_TITLE } from "@shared/chat/types";
import type { MenubarChat, MenubarOrder, MenubarSnapshot } from "./menubar";
import { menubarModel } from "./menubarModel";

const chat = (id: number, column: MenubarChat["column"], projectId = 1, minute = id): MenubarChat => ({ id, title: `チャット${id}`, projectId, column, activeAt: `2026-12-01T10:${String(minute).padStart(2, "0")}:00.000Z` });

const snapshot = (chats: MenubarChat[], order: MenubarOrder = "status"): MenubarSnapshot => ({
  chats,
  projects: [
    { id: 9, name: "共通のプロジェクト", common: true },
    { id: 1, name: "Kickoff", common: false },
    { id: 2, name: "Pin", common: false },
  ],
  prefs: { counts: ["running", "unread", "needs_input"], order },
});

test("menubarModel: 状態ごとは 回答待ち → 未読 → 作業中 の見出しで、中は新しく動いた順。行にプロジェクトの名前（共通は「共通」）", () => {
  const model = menubarModel(snapshot([chat(1, "running"), chat(2, "unread", 9), chat(3, "needs_input", 2), chat(4, "unread")]));
  assert.deepEqual(
    model.sections.map((s) => [s.label, s.column, s.rows.map((r) => [r.chatId, r.projectName])]),
    [
      ["回答待ち", "needs_input", [[3, "Pin"]]],
      ["未読", "unread", [[4, "Kickoff"], [2, "共通"]]],
      ["作業中", "running", [[1, "Kickoff"]]],
    ],
  );
  assert.deepEqual(model.counts, { running: 1, unread: 2, needs_input: 1 });
});

test("menubarModel: プロジェクトごとはサイドバーの並びの見出しで、中は状態の順 → 新しく動いた順。空のプロジェクトは出さない", () => {
  const model = menubarModel(snapshot([chat(1, "running"), chat(2, "unread", 9), chat(3, "needs_input"), chat(4, "running")], "project"));
  assert.deepEqual(
    model.sections.map((s) => [s.label, s.projectId, s.rows.map((r) => r.chatId)]),
    [
      ["共通", 9, [2]],
      ["Kickoff", 1, [3, 4, 1]],
    ],
  );
});

test("menubarModel: 1 つの見出しは先頭の 5 件まで、残りは more に数える", () => {
  const chats = Array.from({ length: 7 }, (_, i) => chat(i + 1, "unread"));
  const [only] = menubarModel(snapshot(chats)).sections;
  assert.deepEqual(only.rows.map((r) => r.chatId), [7, 6, 5, 4, 3]);
  assert.equal(only.more, 2);
  assert.equal(menubarModel(snapshot(chats.slice(0, 5))).sections[0].more, 0);
});

test("menubarModel: 並びにないプロジェクト（アーカイブした・消えた）のチャットは数にも一覧にも入れない", () => {
  const model = menubarModel(snapshot([chat(1, "running", 99), chat(2, "running")]));
  assert.deepEqual(model.counts, { running: 1, unread: 0, needs_input: 0 });
  assert.deepEqual(model.sections.flatMap((s) => s.rows.map((r) => r.chatId)), [2]);
});

test("menubarModel: 名前のないチャットは「Untitled Chat」、同じ時刻なら ID の大きい順。空なら見出しなし", () => {
  const model = menubarModel(snapshot([{ ...chat(1, "unread", 1, 5), title: null }, chat(2, "unread", 1, 5)]));
  assert.deepEqual(model.sections[0].rows.map((r) => [r.chatId, r.title]), [
    [2, "チャット2"],
    [1, UNTITLED_CHAT_TITLE],
  ]);
  assert.deepEqual(menubarModel(snapshot([])), { sections: [], counts: { running: 0, unread: 0, needs_input: 0 } });
});
