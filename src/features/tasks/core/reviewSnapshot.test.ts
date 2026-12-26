import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { reviewSnapshot } from "./reviewSnapshot";

test("仕様レビューの記録: タスクのフォルダの .md と、仕様書・設計のフォルダの .html の中身で変わる（更新の時刻・レビューのファイル・控え・ほかの種類のファイルでは変わらない）", async () => {
  const taskDir = tempDir();
  fs.writeFileSync(path.join(taskDir, "仕様.md"), "a");
  fs.mkdirSync(path.join(taskDir, "資料"));
  fs.writeFileSync(path.join(taskDir, "資料", "メモ.md"), "m");
  const spec = () => reviewSnapshot({ side: "spec", taskDir, workDir: null });
  const first = await spec();
  assert.notEqual(first, null);
  // 同じ中身を書き戻しただけ・比べないファイルを書いただけなら同じ
  fs.writeFileSync(path.join(taskDir, "仕様.md"), "a");
  for (const dir of ["_spec-reviews", "_impl-reviews"]) {
    fs.mkdirSync(path.join(taskDir, dir));
    fs.writeFileSync(path.join(taskDir, dir, "1.md"), "指摘");
    fs.writeFileSync(path.join(taskDir, dir, "メモ.md"), "指摘のメモ");
  }
  fs.writeFileSync(path.join(taskDir, ".kickoff-task.json"), "{}");
  fs.writeFileSync(path.join(taskDir, "図.drawio"), "<mxfile/>");
  assert.equal(await spec(), first);
  // 中の .md を直すと変わる（下のフォルダのものも）
  fs.writeFileSync(path.join(taskDir, "資料", "メモ.md"), "m2");
  assert.notEqual(await spec(), first);
  // 設計書はレビューで見るので、直すと変わる
  const beforeDesign = await spec();
  fs.mkdirSync(path.join(taskDir, "_design"));
  fs.writeFileSync(path.join(taskDir, "_design", "design.md"), "d");
  assert.notEqual(await spec(), beforeDesign);
  // HTML は仕様書・設計のフォルダの中のものだけ（ほかの HTML は利用者の資料で、仕様ではない）
  const beforeHtml = await spec();
  fs.writeFileSync(path.join(taskDir, "画面案.html"), "<p>");
  fs.writeFileSync(path.join(taskDir, "資料", "仕様.html"), "<p>");
  assert.equal(await spec(), beforeHtml);
  for (const dir of ["_spec", "_design"]) {
    fs.mkdirSync(path.join(taskDir, dir), { recursive: true });
    fs.writeFileSync(path.join(taskDir, dir, "画面.html"), "<p>1");
    const withHtml = await spec();
    assert.notEqual(withHtml, beforeHtml, dir);
    fs.writeFileSync(path.join(taskDir, dir, "画面.html"), "<p>2");
    assert.notEqual(await spec(), withHtml, dir);
  }
  // フォルダがなければ比べられない
  assert.equal(await reviewSnapshot({ side: "spec", taskDir: path.join(taskDir, "ない"), workDir: null }), null);
});

test("実装後レビューの記録: .md に加えて作業場所の Git（HEAD とまだコミットしていない変更の中身）で変わる。Git でない・作業場所がなければ比べられない", async () => {
  const taskDir = tempDir();
  fs.writeFileSync(path.join(taskDir, "仕様.md"), "a");
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  const impl = () => reviewSnapshot({ side: "impl", taskDir, workDir: dir });
  const first = await impl();
  assert.notEqual(first, null);
  assert.equal(await impl(), first);
  // まだコミットしていない変更は、さらに直しても見分ける
  fs.writeFileSync(path.join(dir, "a.txt"), "b\n");
  const changed = await impl();
  assert.notEqual(changed, first);
  fs.writeFileSync(path.join(dir, "a.txt"), "c\n");
  const again = await impl();
  assert.notEqual(again, changed);
  // コミットすると HEAD が変わる
  git("commit", "-qam", "c");
  assert.notEqual(await impl(), again);
  const committed = await impl();
  // 作業場所の中のレビューのファイルと控えは比べない（ノートのフォルダが作業場所の中にあるとき）
  const reviews = path.join(dir, "notes", "_tasks", "0001_a", "_impl-reviews");
  fs.mkdirSync(reviews, { recursive: true });
  fs.writeFileSync(path.join(reviews, "画面.png"), "p");
  fs.writeFileSync(path.join(dir, ".kickoff-task.json"), "{}");
  assert.equal(await impl(), committed);
  assert.equal(await reviewSnapshot({ side: "impl", taskDir, workDir: null }), null);
  assert.equal(await reviewSnapshot({ side: "impl", taskDir, workDir: tempDir() }), null);
});
