// AI の探すツール・画面を開くツールに渡すゴミ箱の中身（AI に見せないノートは、あることも知らせない）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { StoredTrashItem } from "@/features/trash/core/index";
import { makeProject } from "@shared/projects/testing";
import type { TrashKind } from "@shared/trash/types";
import { pickTrashItem, trashAiItems } from "./paletteItems";

const item = (id: string, kind: TrashKind, label: string, origin: string | null = null, is_dir = false): StoredTrashItem => ({
  id,
  project_id: 7,
  kind,
  label,
  origin,
  is_dir,
  size: null,
  chat_id: null,
  by_chat_id: null,
  by_chat_title: null,
  session_cause: null,
  kept_reason: null,
  trashed_at: "2026-12-13T01:02:03.000Z",
  expires_at: "2026-12-16T01:02:03.000Z",
  details: {} as StoredTrashItem["details"],
  purge_started_at: null,
});

const items = [
  item("t1", "file", "メモ.md", "/repo/docs/メモ.md"),
  item("t2", "ai_hidden_note", "秘密.md", "/notes/秘密.md"),
  item("t3", "chat", "ログインを直す"),
  item("t4", "file", "build", "/repo/build", true),
  item("t5", "file", "メモ.md", "/repo/old/メモ.md"),
];

test("pickTrashItem: ID か、名前がぴったり 1 つの行を引く。AI に見せないノートは ID でも名前でも「ない」", () => {
  assert.equal(pickTrashItem(items, "t3").label, "ログインを直す");
  assert.equal(pickTrashItem(items, "ログインを直す").id, "t3");
  assert.throws(() => pickTrashItem(items, "メモ.md"), /ゴミ箱に「メモ.md」が 2 件あります（search_kickoff の返す ID で指す）/);
  for (const hidden of ["t2", "秘密.md"]) assert.throws(() => pickTrashItem(items, hidden), new RegExp(`ゴミ箱に「${hidden}」はありません（もう戻した・消えたものと、AI に見せないノートは開けない`));
});

test("trashAiItems: 探すツールに AI に見せないノートを出さず、種類・元のフォルダ・消した時刻を添える。開くのはゴミ箱の行", async () => {
  const read: number[] = [];
  const trash = trashAiItems({
    list: async (projectId) => {
      read.push(projectId);
      return items;
    },
  });
  // 元のフォルダは、チャットの所のプロジェクトのフォルダから見た場所
  const place = { project: makeProject(7, { repo_path: "/repo" }), projectId: 7, worktree: null, workdir: "/repo", common: false };
  const hits = (await trash.search?.list(place)) ?? [];
  assert.deepEqual(
    hits.map((h) => [h.label, h.hint, h.item]),
    [
      ["メモ.md", "ゴミ箱・ファイル・docs・消した時刻 2026-12-13T01:02:03.000Z", "t1"],
      ["ログインを直す", "ゴミ箱・チャット・消した時刻 2026-12-13T01:02:03.000Z", "t3"],
      ["build", "ゴミ箱・フォルダ・消した時刻 2026-12-13T01:02:03.000Z", "t4"],
      ["メモ.md", "ゴミ箱・ファイル・old・消した時刻 2026-12-13T01:02:03.000Z", "t5"],
    ],
  );
  assert.deepEqual(await trash.resolve(place, "t5"), { item: { kind: "trash_item", id: "t5" }, label: "ゴミ箱の「メモ.md」" });
  await assert.rejects(trash.resolve(place, "t2"), /ゴミ箱に「t2」はありません/);
  assert.deepEqual(read, [7, 7, 7]);
});
