import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskRef, TaskRefKind } from "@shared/tasks/types";
import { refLabelOf, refOpenOf, refsPointToTask, taskTargetInput } from "./refModel";

const ref = (kind: TaskRefKind, target: string): TaskRef => ({ id: 1, kind, target, memo: null });

test("参考資料の開く先: 種類ごとの場所（読めない番号・URL は押せない）", () => {
  assert.deepEqual(refOpenOf(ref("note", "_design/画面.md")), { kind: "note", path: "_design/画面.md" });
  assert.deepEqual(refOpenOf(ref("file", "src/index.ts")), { kind: "file", path: "src/index.ts" });
  assert.deepEqual(refOpenOf(ref("url", "https://example.com/a")), { kind: "url", url: "https://example.com/a" });
  assert.equal(refOpenOf(ref("url", "file:///etc/hosts")), null);
  assert.deepEqual(refOpenOf(ref("task", "12")), { kind: "task", projectId: null, number: 12 });
  assert.deepEqual(refOpenOf(ref("task", "5:12")), { kind: "task", projectId: 5, number: 12 });
  assert.equal(refOpenOf(ref("task", "0")), null);
  assert.equal(refOpenOf(ref("task", "x:1")), null);
  assert.deepEqual(refOpenOf(ref("chat", "345")), { kind: "chat", chatId: 345 });
  assert.equal(refOpenOf(ref("chat", "x")), null);
});

test("参考資料の名前: ノート・ファイルはファイル名、URL はホストと道（全文は乗せたときに）", () => {
  assert.deepEqual(refLabelOf(ref("note", "_design/画面.md"), null), { label: "画面.md", tip: "_design/画面.md", missing: false });
  assert.deepEqual(refLabelOf(ref("file", "src/index.ts"), null), { label: "index.ts", tip: "src/index.ts", missing: false });
  assert.deepEqual(refLabelOf(ref("url", "https://example.com/docs/a?x=1"), null), { label: "example.com/docs/a?x=1", tip: "https://example.com/docs/a?x=1", missing: false });
  assert.equal(refLabelOf(ref("url", "https://example.com/"), null).label, "example.com");
  // 先がなければ名前に添えて押せなくする（全文はパスのまま添える）
  assert.deepEqual(refLabelOf(ref("note", "_design/画面.md"), null, { missing: true }), { label: "画面.md（見つかりません）", tip: "_design/画面.md（見つかりません）", missing: true });
  assert.deepEqual(refLabelOf(ref("file", "src"), null, { missing: true }), { label: "src（見つかりません）", tip: "src（見つかりません）", missing: true });
});

test("参考資料の名前: タスクは番号と名前（ないタスクは見つからないと出す）、チャットは名前", () => {
  assert.deepEqual(refLabelOf(ref("task", "12"), "一覧を直す"), { label: "0012 一覧を直す", tip: "0012 一覧を直す", missing: false });
  assert.deepEqual(refLabelOf(ref("task", "12"), null), { label: "0012（見つかりません）", tip: "0012（見つかりません）", missing: true });
  // 一覧がまだ届いていなければ番号だけ（見つからないとは言わない）
  assert.deepEqual(refLabelOf(ref("task", "12"), undefined), { label: "0012", tip: "0012", missing: false });
  // ほかのプロジェクトのタスクは番号の前にその名前（プロジェクトが見つからなければ「ほかのプロジェクトの」）
  assert.equal(refLabelOf(ref("task", "5:12"), "向こうの作業", { project: "kickoff" }).label, "kickoff 0012 向こうの作業");
  assert.deepEqual(refLabelOf(ref("task", "5:12"), null, { project: null }), { label: "ほかのプロジェクトの 0012（見つかりません）", tip: "ほかのプロジェクトの 0012（見つかりません）", missing: true });
  assert.equal(refLabelOf(ref("chat", "345"), "調べる").label, "調べる");
  assert.equal(refLabelOf(ref("chat", "345"), null).label, "チャット 345");
});

test("「＋」で選んだプロジェクトのタスクの先: 同じプロジェクトは番号のまま、ほかのプロジェクトは「プロジェクト ID:番号」", () => {
  assert.equal(taskTargetInput(1, 1, " 0063 "), "0063");
  assert.equal(taskTargetInput(5, 1, "63"), "5:63");
});

test("参考資料がほかのプロジェクトのタスクを指すか: ID で書いた先の番号が合う（番号のない知らせはそのプロジェクトのどれか）。同じプロジェクトの番号は見ない", () => {
  const refs = [ref("task", "5:12"), ref("task", "7"), ref("note", "5:12"), ref("task", "x:1")];
  assert.equal(refsPointToTask(refs, 5, 12), true);
  assert.equal(refsPointToTask(refs, 5, null), true);
  assert.equal(refsPointToTask(refs, 5, 13), false);
  assert.equal(refsPointToTask(refs, 6, null), false);
  // 同じプロジェクトのタスク（番号だけの先）はどの ID とも合わない（名前は画面が一覧から引く）
  assert.equal(refsPointToTask([ref("task", "7")], 1, 7), false);
});
