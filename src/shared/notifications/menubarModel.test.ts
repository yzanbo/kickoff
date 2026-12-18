import assert from "node:assert/strict";
import { test } from "vitest";
import { UNTITLED_CHAT_TITLE } from "@shared/chat/types";
import type { MenubarChat, MenubarOrder, MenubarSnapshot } from "./menubar";
import { MENUBAR_TITLE_MAX, menubarModel } from "./menubarModel";

/** 隅は既定で列と同じ（失敗は読んだあとの失敗 = 隅に出さない） */
const chat = (id: number, column: MenubarChat["column"], projectId = 1, minute = id, corner: MenubarChat["corner"] = column === "failed" ? null : column): MenubarChat => ({
  id,
  title: `チャット${id}`,
  task: null,
  projectId,
  column,
  corner,
  activeAt: `2026-12-01T10:${String(minute).padStart(2, "0")}:00.000Z`,
});

const snapshot = (chats: MenubarChat[], order: MenubarOrder = "status"): MenubarSnapshot => ({
  chats,
  projects: [
    { id: 9, name: "共通のプロジェクト", common: true },
    { id: 1, name: "Kickoff", common: false },
    { id: 2, name: "Pin", common: false },
  ],
  prefs: { counts: ["running", "needs_input", "unread"], order },
});

test("menubarModel: 状態ごとは 作業中 → 回答待ち → 未読 → 失敗 の見出しで、中は新しく動いた順。行にプロジェクトの名前（共通は「共通」）", () => {
  const model = menubarModel(snapshot([chat(1, "running"), chat(2, "unread", 9), chat(3, "needs_input", 2), chat(4, "unread"), chat(5, "failed")]));
  assert.deepEqual(
    model.sections.map((s) => [s.label, s.column, s.rows.map((r) => [r.chatId, r.projectName])]),
    [
      ["作業中", "running", [[1, "Kickoff"]]],
      ["回答待ち", "needs_input", [[3, "Pin"]]],
      ["未読", "unread", [[4, "Kickoff"], [2, "共通"]]],
      ["失敗", "failed", [[5, "Kickoff"]]],
    ],
  );
  assert.deepEqual(model.counts, { running: 1, unread: 2, needs_input: 1 });
});

test("menubarModel: 数は隅の数え方（まだ読んでいない失敗は未読に数え、読んだあとに残った失敗は数えない）。一覧では失敗の見出しに並ぶ", () => {
  const model = menubarModel(snapshot([chat(1, "failed", 1, 1, "unread"), chat(2, "failed"), chat(3, "unread")]));
  assert.deepEqual(model.counts, { running: 0, needs_input: 0, unread: 2 });
  assert.deepEqual(
    model.sections.map((s) => [s.column, s.rows.map((r) => r.chatId)]),
    [
      ["unread", [3]],
      ["failed", [2, 1]],
    ],
  );
});

test("menubarModel: プロジェクトごとはサイドバーの並びの見出しで、中は状態の順 → 新しく動いた順。空のプロジェクトは出さない", () => {
  const model = menubarModel(snapshot([chat(1, "running"), chat(2, "unread", 9), chat(3, "needs_input"), chat(4, "running"), chat(5, "failed")], "project"));
  assert.deepEqual(
    model.sections.map((s) => [s.label, s.projectId, s.rows.map((r) => r.chatId)]),
    [
      ["共通", 9, [2]],
      ["Kickoff", 1, [4, 1, 3, 5]],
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

test("menubarModel: タスクのチャットは名前の前に番号、後ろに状態。長い名前は名前だけを切り、番号と状態は残す", () => {
  const long = "あ".repeat(MENUBAR_TITLE_MAX + 5);
  const model = menubarModel(snapshot([{ ...chat(1, "unread"), task: { number: 63, state: "impl_waiting" } }, { ...chat(2, "unread"), title: long, task: { number: 7, state: "implementing" } }]));
  assert.deepEqual(model.sections[0].rows.map((r) => r.title), [`0007 ${"あ".repeat(MENUBAR_TITLE_MAX - 1)}… ［実装中］`, "0063 チャット1 ［実装待ち］"]);
});
