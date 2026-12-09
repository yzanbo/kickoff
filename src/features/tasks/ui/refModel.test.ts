import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskRef, TaskRefKind } from "@shared/tasks/types";
import { refLabelOf, refOpenOf } from "./refModel";

const ref = (kind: TaskRefKind, target: string): TaskRef => ({ id: 1, kind, target, memo: null });

test("参考資料の開く先: 種類ごとの場所（読めない番号・URL は押せない）", () => {
  assert.deepEqual(refOpenOf(ref("note", "設計/画面.md")), { kind: "note", path: "設計/画面.md" });
  assert.deepEqual(refOpenOf(ref("file", "src/index.ts")), { kind: "file", path: "src/index.ts" });
  assert.deepEqual(refOpenOf(ref("url", "https://example.com/a")), { kind: "url", url: "https://example.com/a" });
  assert.equal(refOpenOf(ref("url", "file:///etc/hosts")), null);
  assert.deepEqual(refOpenOf(ref("task", "12")), { kind: "task", number: 12 });
  assert.equal(refOpenOf(ref("task", "0")), null);
  assert.deepEqual(refOpenOf(ref("chat", "345")), { kind: "chat", chatId: 345 });
  assert.equal(refOpenOf(ref("chat", "x")), null);
});

test("参考資料の名前: ノート・ファイルはファイル名、URL はホストと道（全文は乗せたときに）", () => {
  assert.deepEqual(refLabelOf(ref("note", "設計/画面.md"), null), { label: "画面.md", tip: "設計/画面.md", missing: false });
  assert.deepEqual(refLabelOf(ref("file", "src/index.ts"), null), { label: "index.ts", tip: "src/index.ts", missing: false });
  assert.deepEqual(refLabelOf(ref("url", "https://example.com/docs/a?x=1"), null), { label: "example.com/docs/a?x=1", tip: "https://example.com/docs/a?x=1", missing: false });
  assert.equal(refLabelOf(ref("url", "https://example.com/"), null).label, "example.com");
});

test("参考資料の名前: タスクは番号と名前（ないタスクは見つからないと出す）、チャットは名前", () => {
  assert.deepEqual(refLabelOf(ref("task", "12"), "一覧を直す"), { label: "0012 一覧を直す", tip: "0012 一覧を直す", missing: false });
  assert.deepEqual(refLabelOf(ref("task", "12"), null), { label: "0012（見つかりません）", tip: "0012（見つかりません）", missing: true });
  // 一覧がまだ届いていなければ番号だけ（見つからないとは言わない）
  assert.deepEqual(refLabelOf(ref("task", "12"), undefined), { label: "0012", tip: "0012", missing: false });
  assert.equal(refLabelOf(ref("chat", "345"), "調べる").label, "調べる");
  assert.equal(refLabelOf(ref("chat", "345"), null).label, "チャット 345");
});
